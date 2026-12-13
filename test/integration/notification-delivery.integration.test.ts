import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  notificationDeliveries,
  notificationPreferences,
  notifications,
  outboxEvents,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import {
  claimPendingOutboxEvents,
  insertOutboxEvent,
  markOutboxEventPublished,
} from '@/modules/audit/outbox.repository';
import {
  claimNotificationDelivery,
  completeNotificationDelivery,
  createNotificationDeliveries,
  listNotificationDeliveries,
} from '@/modules/notifications/notifications.repository';
import { NOTIFICATION_DISPATCH_EVENT, notify } from '@/modules/notifications/notifications.service';
import { closeQueues, notificationQueue } from '@/queues';
import { processNotification } from '@/queues/workers/notification.worker';
import { processOutboxEvents } from '@/queues/workers/outbox.worker';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
});

test('REM-02 durable notification channel handoff, fencing, and recovery', async (t) => {
  const run = randomUUID();
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Notif Delivery Fixture', slug: `notif-deliv-${run}`, status: 'ACTIVE' })
    .returning();
  const [user] = await db
    .insert(users)
    .values({
      email: `notif-deliv-${run}@example.test`,
      firstName: 'Notif',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(tenant && user);

  const [member] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenant.id, userId: user.id, status: 'ACTIVE' })
    .returning();
  assert.ok(member);

  await t.test(
    'queue outage during outbox relay retries cleanly and does not duplicate notifications',
    async (subtest) => {
      const dedupeKey = `outage-${randomUUID()}`;
      await notify({
        tenantId: tenant.id,
        recipients: [{ userId: user.id, memberId: member.id, email: user.email }],
        type: 'task.assigned',
        title: 'Task assigned',
        body: 'You were assigned a task',
        dedupeKey,
      });

      const [notif] = await db
        .select()
        .from(notifications)
        .where(
          and(eq(notifications.recipientUserId, user.id), eq(notifications.dedupeKey, dedupeKey)),
        );
      assert.ok(notif);

      const deliveriesBefore = await listNotificationDeliveries(notif.id);
      assert.equal(deliveriesBefore.length, 1);
      assert.equal(deliveriesBefore[0]?.channel, 'EMAIL');
      assert.equal(deliveriesBefore[0]?.status, 'PENDING');

      // Simulate BullMQ queue outage
      const queueMock = subtest.mock.method(notificationQueue, 'add', async () => {
        throw new Error('Redis queue unavailable');
      });
      const failedRelay = await processOutboxEvents();
      assert.ok(failedRelay.failed >= 1);
      queueMock.mock.restore();

      const deliveriesAfterFail = await listNotificationDeliveries(notif.id);
      assert.equal(deliveriesAfterFail[0]?.status, 'PENDING');

      // Re-calling notify with same dedupeKey must not create a second notification
      await notify({
        tenantId: tenant.id,
        recipients: [{ userId: user.id, memberId: member.id, email: user.email }],
        type: 'task.assigned',
        title: 'Task assigned',
        body: 'You were assigned a task',
        dedupeKey,
      });
      const allNotifs = await db
        .select()
        .from(notifications)
        .where(
          and(eq(notifications.recipientUserId, user.id), eq(notifications.dedupeKey, dedupeKey)),
        );
      assert.equal(allNotifs.length, 1);

      // Recovery: relay now succeeds and marks delivery QUEUED
      const enqueuedJobs: string[] = [];
      const recoverMock = subtest.mock.method(
        notificationQueue,
        'add',
        async (_name: string, _data: unknown, opts?: { jobId?: string }) => {
          if (opts?.jobId) enqueuedJobs.push(opts.jobId);
          return {} as never;
        },
      );
      const okRelay = await processOutboxEvents();
      assert.ok(okRelay.processed >= 1);
      recoverMock.mock.restore();

      const deliveriesAfterRecover = await listNotificationDeliveries(notif.id);
      assert.equal(deliveriesAfterRecover[0]?.status, 'QUEUED');
      assert.ok(enqueuedJobs.includes(`notif-email-${deliveriesAfterRecover[0]?.id}`));
    },
  );

  await t.test(
    'completed channel is not resent when a sibling channel is added or retried',
    async (subtest) => {
      const dedupeKey = `sibling-${randomUUID()}`;
      await notify({
        tenantId: tenant.id,
        recipients: [{ userId: user.id, memberId: member.id, email: user.email }],
        type: 'task.assigned',
        title: 'Sibling channel check',
        body: 'Body',
        dedupeKey,
      });

      const [notif] = await db
        .select()
        .from(notifications)
        .where(
          and(eq(notifications.recipientUserId, user.id), eq(notifications.dedupeKey, dedupeKey)),
        );
      assert.ok(notif);

      const [emailDelivery] = await listNotificationDeliveries(notif.id);
      assert.ok(emailDelivery);

      // Mark EMAIL as ACCEPTED
      const claimedEmail = await claimNotificationDelivery(emailDelivery.id, 'EMAIL');
      assert.ok(claimedEmail?.claimToken);
      await completeNotificationDelivery(claimedEmail.id, claimedEmail.claimToken, {
        status: 'ACCEPTED',
        providerReference: 'msg-123',
        dispatchedAt: new Date(),
      });

      // Add a PENDING PUSH delivery intent on the same notification
      await createNotificationDeliveries([
        {
          notificationId: notif.id,
          tenantId: tenant.id,
          recipientUserId: user.id,
          channel: 'PUSH',
          status: 'PENDING',
        },
      ]);

      // Retry notify() with same dedupeKey: only PENDING PUSH gets a new outbox event
      await notify({
        tenantId: tenant.id,
        recipients: [{ userId: user.id, memberId: member.id, email: user.email }],
        type: 'task.assigned',
        title: 'Sibling channel check',
        body: 'Body',
        dedupeKey,
      });

      const enqueuedChannels: string[] = [];
      subtest.mock.method(notificationQueue, 'add', async (name: string) => {
        enqueuedChannels.push(name);
        return {} as never;
      });
      await processOutboxEvents();

      assert.deepEqual(enqueuedChannels, ['send-push']);
      const after = await listNotificationDeliveries(notif.id);
      const emailRow = after.find((d) => d.channel === 'EMAIL');
      const pushRow = after.find((d) => d.channel === 'PUSH');
      assert.equal(emailRow?.status, 'ACCEPTED');
      assert.equal(pushRow?.status, 'QUEUED');
    },
  );

  await t.test(
    'outbox claim fencing prevents concurrent double-claim and rejects stale acks',
    async () => {
      const event = await insertOutboxEvent({
        tenantId: tenant.id,
        eventType: 'task.updated.socket_only',
        payload: { userId: user.id, test: true },
      });

      // Simulate an expired PROCESSING lease held by a dead worker
      const staleToken = randomUUID();
      await db
        .update(outboxEvents)
        .set({
          status: 'PROCESSING',
          claimToken: staleToken,
          leaseExpiresAt: new Date(Date.now() - 1_000),
        })
        .where(eq(outboxEvents.id, event.id));

      const claimed = await claimPendingOutboxEvents(50, db);
      const ourClaim = claimed.find((c) => c.id === event.id);
      assert.ok(ourClaim);
      assert.notEqual(ourClaim.claimToken, staleToken);

      // Second concurrent relay cannot claim the unexpired PROCESSING row
      const secondClaim = await claimPendingOutboxEvents(50, db);
      assert.equal(
        secondClaim.some((c) => c.id === event.id),
        false,
      );

      // Stale worker ack fails
      const staleAck = await markOutboxEventPublished(event.id, db, staleToken);
      assert.equal(staleAck, null);

      // Active worker ack succeeds
      const validAck = await markOutboxEventPublished(event.id, db, ourClaim.claimToken);
      assert.equal(validAck?.status, 'PUBLISHED');
    },
  );

  await t.test(
    'notification worker rechecks user preferences before send and marks SKIPPED if opted out',
    async () => {
      const dedupeKey = `optout-${randomUUID()}`;
      await notify({
        tenantId: tenant.id,
        recipients: [{ userId: user.id, memberId: member.id, email: user.email }],
        type: 'task.assigned',
        title: 'Opt-out check',
        body: 'Body',
        dedupeKey,
      });

      const [notif] = await db
        .select()
        .from(notifications)
        .where(
          and(eq(notifications.recipientUserId, user.id), eq(notifications.dedupeKey, dedupeKey)),
        );
      assert.ok(notif);
      const [delivery] = await listNotificationDeliveries(notif.id);
      assert.ok(delivery);

      // User disables EMAIL for PRODUCT/SYSTEM category after notification creation
      const [pref] = await db
        .select()
        .from(notificationPreferences)
        .where(
          and(
            eq(notificationPreferences.userId, user.id),
            eq(notificationPreferences.tenantId, tenant.id),
            eq(notificationPreferences.category, notif.category),
          ),
        );
      if (pref) {
        await db
          .update(notificationPreferences)
          .set({ channelEmail: false })
          .where(eq(notificationPreferences.id, pref.id));
      } else {
        await db.insert(notificationPreferences).values({
          userId: user.id,
          tenantId: tenant.id,
          category: notif.category,
          channelEmail: false,
          channelPush: false,
        });
      }

      await processNotification({
        id: 'job-optout',
        name: 'send-email',
        data: {
          deliveryId: delivery.id,
          notificationId: notif.id,
          userId: user.id,
          email: user.email,
          title: notif.title,
          body: notif.body,
          tenantId: tenant.id,
          type: notif.type,
        },
      } as never);

      const [updated] = await db
        .select()
        .from(notificationDeliveries)
        .where(eq(notificationDeliveries.id, delivery.id));
      assert.equal(updated?.status, 'SKIPPED');

      // Clean up any leftover outbox events from this test
      await db
        .update(outboxEvents)
        .set({ status: 'PUBLISHED', processedAt: new Date() })
        .where(
          and(
            eq(outboxEvents.tenantId, tenant.id),
            eq(outboxEvents.eventType, NOTIFICATION_DISPATCH_EVENT),
          ),
        );
    },
  );
});
