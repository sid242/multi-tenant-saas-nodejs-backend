import type { Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import { logger } from '@/config/logger';
import { notifications } from '@/db/schema/index';
import {
  claimPendingOutboxEvents,
  markOutboxEventFailed,
  markOutboxEventPublished,
} from '@/modules/audit/outbox.repository';
import {
  invalidateTenantBillingCache,
  notifyPlanChange,
} from '@/modules/billing/billing-plans-entitlements.service';
import { razorpayGateway } from '@/modules/billing/providers/razorpay';
import { resolveSafePushContent } from '@/modules/notifications/notifications.catalog';
import {
  findNotificationDeliveryById,
  markNotificationDeliveryQueued,
} from '@/modules/notifications/notifications.repository';
import { NOTIFICATION_DISPATCH_EVENT } from '@/modules/notifications/notifications.service';
import {
  enqueueStaffPasswordResetDelivery,
  STAFF_RESET_DELIVERY_EVENT,
} from '@/modules/platform/identity/staff-password-reset-delivery';
import { handleTaskOutboxEvent } from '@/modules/tasks/task-outbox.handler';
import { notificationQueue } from '@/queues/index';
import { emitToRoom, emitToUser, emitToWorkspaceUser } from '@/sockets/emitter';

const notificationDispatchSchema = z
  .object({
    version: z.literal(1),
    deliveryId: z.string().uuid(),
    notificationId: z.string().uuid(),
    channel: z.enum(['EMAIL', 'PUSH']),
    tenantId: z.string().uuid().nullable().optional(),
    recipientUserId: z.string().uuid(),
    email: z.string().email().nullable().optional(),
  })
  .strict();

async function handleNotificationDispatchOutbox(event: {
  id: string;
  tenantId: string | null;
  payload: unknown;
}): Promise<void> {
  const payload = notificationDispatchSchema.parse(event.payload);
  const delivery = await findNotificationDeliveryById(payload.deliveryId);
  if (!delivery) {
    logger.warn(
      { eventId: event.id, deliveryId: payload.deliveryId },
      'Notification delivery intent not found; skipping outbox dispatch',
    );
    return;
  }

  if (
    delivery.notificationId !== payload.notificationId ||
    delivery.channel !== payload.channel ||
    delivery.recipientUserId !== payload.recipientUserId ||
    (delivery.tenantId ?? null) !== (event.tenantId ?? null)
  ) {
    throw new Error('Notification delivery outbox payload does not match authoritative intent');
  }

  if (delivery.status !== 'PENDING') {
    return;
  }

  const [notification] = await db
    .select()
    .from(notifications)
    .where(eq(notifications.id, delivery.notificationId))
    .limit(1);

  if (!notification) {
    logger.warn(
      { eventId: event.id, notificationId: delivery.notificationId },
      'Notification not found for delivery intent; skipping outbox dispatch',
    );
    return;
  }

  if (delivery.channel === 'EMAIL') {
    await notificationQueue.add(
      'send-email',
      {
        deliveryId: delivery.id,
        notificationId: notification.id,
        userId: delivery.recipientUserId,
        email: payload.email ?? undefined,
        title: notification.title,
        body: notification.body,
        link: notification.link,
        tenantId: delivery.tenantId,
        type: notification.type,
      },
      {
        jobId: `notif-email-${delivery.id}`,
        removeOnComplete: true,
      },
    );
  } else {
    const safePush = resolveSafePushContent(
      notification.type,
      notification.title,
      notification.body,
    );
    await notificationQueue.add(
      'send-push',
      {
        deliveryId: delivery.id,
        notificationId: notification.id,
        actorType: 'USER',
        actorId: delivery.recipientUserId,
        userId: delivery.recipientUserId,
        title: safePush.title,
        body: safePush.body,
        link: notification.link,
        tenantId: delivery.tenantId ?? null,
        category: notification.category,
      },
      {
        jobId: `notif-push-${delivery.id}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
      },
    );
  }

  await markNotificationDeliveryQueued(delivery.id);
}

async function dispatchOutboxEvent(event: {
  id: string;
  tenantId: string | null;
  eventType: string;
  payload: unknown;
}) {
  if (event.eventType === 'billing.full-refund-settled' && event.tenantId) {
    const { providerSubscriptionId, oldPlanKey } = z
      .object({ providerSubscriptionId: z.string().nullable(), oldPlanKey: z.string().nullable() })
      .parse(event.payload);
    await invalidateTenantBillingCache(event.tenantId);
    if (providerSubscriptionId)
      await razorpayGateway.cancelRazorpaySubscription(providerSubscriptionId, false);
    await notifyPlanChange(event.tenantId, oldPlanKey, 'FREE', event.id);
    return;
  }
  if (event.eventType === STAFF_RESET_DELIVERY_EVENT) {
    await enqueueStaffPasswordResetDelivery(event.id, event.payload);
    return;
  }
  if (event.eventType === NOTIFICATION_DISPATCH_EVENT) {
    await handleNotificationDispatchOutbox(event);
    return;
  }
  if (event.eventType.startsWith('task.')) {
    await handleTaskOutboxEvent(event);
    return;
  }
  const payload = z.record(z.string(), z.unknown()).parse(event.payload ?? {});
  if (typeof payload?.userId === 'string' && event.tenantId) {
    emitToWorkspaceUser(event.tenantId, payload.userId, event.eventType, payload);
  } else if (typeof payload?.userId === 'string') {
    emitToUser(payload.userId, event.eventType, payload);
  } else if (event.tenantId) {
    emitToRoom(`tenant:${event.tenantId}`, event.eventType, payload);
  }
}

/**
 * Transactional Outbox Worker:
 * Claims pending outbox events and recovers expired PROCESSING leases using FOR UPDATE SKIP LOCKED
 * with per-claim fencing tokens, dispatches them reliably, and acknowledges only the active lease.
 */
export async function processOutboxEvents(
  _job?: Job,
): Promise<{ processed: number; failed: number }> {
  try {
    const events = await claimPendingOutboxEvents(50, db);
    if (!events || events.length === 0) {
      return { processed: 0, failed: 0 };
    }

    let processed = 0;
    let failed = 0;

    for (const event of events) {
      const claimToken = event.claimToken;
      if (!claimToken) continue;

      try {
        if (event.leaseExpiresAt && Date.now() > event.leaseExpiresAt.getTime()) {
          logger.warn(
            { eventId: event.id, eventType: event.eventType },
            'Outbox event lease expired before dispatch; skipping stale acknowledgement',
          );
          continue;
        }
        await dispatchOutboxEvent(event);
        const acked = await markOutboxEventPublished(event.id, db, claimToken);
        if (acked) {
          processed++;
        } else {
          logger.warn(
            { eventId: event.id, eventType: event.eventType },
            'Outbox event claim lost before publish acknowledgement',
          );
        }
      } catch (err: unknown) {
        failed++;
        logger.error(
          { err, eventId: event.id, eventType: event.eventType },
          'Failed to deliver transactional outbox event',
        );
        // Delivery errors may contain provider details; keep persisted diagnostics generic.
        await markOutboxEventFailed(event.id, 'Outbox event delivery error', db, claimToken);
      }
    }

    if (processed > 0 || failed > 0) {
      logger.info(
        { processed, failed, batchSize: events.length },
        'Dispatched transactional outbox event batch',
      );
    }

    return { processed, failed };
  } catch (error) {
    logger.error({ err: error }, 'Outbox processing worker batch failed');
    return { processed: 0, failed: 1 };
  }
}
