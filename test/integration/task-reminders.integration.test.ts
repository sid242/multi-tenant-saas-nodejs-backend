import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test, type TestContext } from 'node:test';
import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  notifications,
  tenantMembers,
  tenants,
  tenantTaskReminders,
  tenantTasks,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { processDueTaskRemindersForDb } from '@/modules/tasks/task-reminders.worker';
import { createTaskDto } from '@/modules/tasks/tasks.dto';
import { tenantTasksV11Repo } from '@/modules/tasks/tenant-tasks-v11.repository';
import { createTenantTask } from '@/modules/tasks/tenant-tasks.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
});

test('task reminders persist truthful delivery and terminal states', async (t) => {
  const run = randomUUID();
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Reminder fixture', slug: `reminders-${run}`, status: 'ACTIVE' })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `reminders-${run}@example.test`, firstName: 'Reminder', status: 'ACTIVE' })
    .returning();
  assert.ok(tenant && user);
  const [member] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenant.id, userId: user.id, status: 'ACTIVE' })
    .returning();
  assert.ok(member);
  const actor = { tenantId: tenant.id, userId: user.id, memberId: member.id, permissions: ['*'] };

  async function fixture(remindAt = new Date(Date.now() - 60_000)) {
    const task = await withTenantTransaction(actor.tenantId, () =>
      createTenantTask(createTaskDto.parse({ title: 'Reminder task' }), actor),
    );
    const [reminder] = await withTenantTransaction(actor.tenantId, (tx) =>
      tx
        .insert(tenantTaskReminders)
        .values({
          tenantId: actor.tenantId,
          taskId: task.id,
          recipientMemberId: actor.memberId,
          remindAt,
          dedupeKey: randomUUID(),
        })
        .returning(),
    );
    assert.ok(reminder);
    return { task, reminder };
  }

  async function readReminder(id: string) {
    const [row] = await db.select().from(tenantTaskReminders).where(eq(tenantTaskReminders.id, id));
    assert.ok(row);
    return row;
  }

  function mockNotificationInsertFailure(subtest: TestContext, message: string) {
    const originalTx = db.transaction.bind(db);
    return subtest.mock.method(db, 'transaction', ((
      cb: Parameters<typeof db.transaction>[0],
      config?: Parameters<typeof db.transaction>[1],
    ) =>
      originalTx(async (tx) => {
        const origTxInsert = tx.insert.bind(tx);
        (tx as unknown as { insert: typeof tx.insert }).insert = ((
          table: Parameters<typeof tx.insert>[0],
        ) => {
          if (table === notifications) throw new Error(message);
          return origTxInsert(table);
        }) as typeof tx.insert;
        return cb(tx);
      }, config)) as typeof db.transaction);
  }

  await t.test(
    'a persistence outage retries, then delivers once with a workspace task link',
    async (subtest) => {
      const { task, reminder } = await fixture();
      const failure = mockNotificationInsertFailure(
        subtest,
        'Fixture reminder notification unavailable',
      );
      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 0,
        cancelled: 0,
        failed: 1,
      });
      const pending = await readReminder(reminder.id);
      assert.equal(pending.status, 'PENDING');
      assert.equal(pending.attempts, 1);
      assert.equal(pending.sentAt, null);
      failure.mock.restore();

      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 1,
        cancelled: 0,
        failed: 0,
      });
      assert.equal((await readReminder(reminder.id)).status, 'SENT');
      assert.ok((await readReminder(reminder.id)).sentAt);
      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 0,
        cancelled: 0,
        failed: 0,
      });
      const delivered = await db
        .select()
        .from(notifications)
        .where(eq(notifications.dedupeKey, `task-reminder:${reminder.dedupeKey}`));
      assert.equal(delivered.length, 1);
      assert.equal(delivered[0]?.tenantId, tenant.id);
      assert.equal(delivered[0]?.recipientUserId, user.id);
      assert.equal(delivered[0]?.link, `/w/${tenant.slug}/tasks?taskId=${task.id}`);
    },
  );

  await t.test(
    'three failed attempts become FAILED without a false sent timestamp',
    async (subtest) => {
      const { reminder } = await fixture();
      mockNotificationInsertFailure(subtest, 'Fixture reminder persistent outage');
      for (let attempt = 1; attempt <= 3; attempt++) {
        assert.equal((await processDueTaskRemindersForDb(db)).failed, 1);
        const row = await readReminder(reminder.id);
        assert.equal(row.attempts, attempt);
        assert.equal(row.status, attempt === 3 ? 'FAILED' : 'PENDING');
        assert.equal(row.sentAt, null);
      }
      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 0,
        cancelled: 0,
        failed: 0,
      });
    },
  );

  await t.test('completed and deleted tasks and suspended recipients cancel delivery', async () => {
    for (const reason of ['completed', 'deleted', 'suspended']) {
      const { task, reminder } = await fixture();
      if (reason === 'suspended') {
        await db
          .update(tenantMembers)
          .set({ status: 'SUSPENDED' })
          .where(eq(tenantMembers.id, member.id));
      } else {
        await db
          .update(tenantTasks)
          .set(reason === 'completed' ? { status: 'COMPLETED' } : { deletedAt: new Date() })
          .where(eq(tenantTasks.id, task.id));
      }
      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 0,
        cancelled: 1,
        failed: 0,
      });
      const row = await readReminder(reminder.id);
      assert.equal(row.status, 'CANCELLED');
      assert.ok(row.cancelledAt);
      assert.equal(row.sentAt, null);
      await db
        .update(tenantMembers)
        .set({ status: 'ACTIVE' })
        .where(eq(tenantMembers.id, member.id));
    }
  });

  await t.test(
    'future reminders stay pending and concurrent pollers deliver a due reminder once',
    async () => {
      const future = await fixture(new Date(Date.now() + 3_600_000));
      const due = await fixture();
      const results = await Promise.all([
        processDueTaskRemindersForDb(db),
        processDueTaskRemindersForDb(db),
      ]);
      assert.equal(
        results.reduce((sum, result) => sum + result.sent, 0),
        1,
      );
      assert.equal((await readReminder(due.reminder.id)).attempts, 1);
      assert.equal((await readReminder(future.reminder.id)).attempts, 0);
      assert.equal((await readReminder(future.reminder.id)).status, 'PENDING');
      const delivered = await db
        .select()
        .from(notifications)
        .where(eq(notifications.dedupeKey, `task-reminder:${due.reminder.dedupeKey}`));
      assert.equal(delivered.length, 1);
    },
  );

  await t.test(
    'abandoned PROCESSING lease recovers after expiry while live leases are not stolen',
    async () => {
      const { reminder } = await fixture();
      const staleToken = randomUUID();
      await db
        .update(tenantTaskReminders)
        .set({
          status: 'PROCESSING',
          attempts: 1,
          claimToken: staleToken,
          leaseExpiresAt: new Date(Date.now() + 60_000),
        })
        .where(eq(tenantTaskReminders.id, reminder.id));

      // Live lease must not be stolen
      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 0,
        cancelled: 0,
        failed: 0,
      });
      assert.equal((await readReminder(reminder.id)).claimToken, staleToken);

      // Expire the lease -> recovery claims with new token, increments attempts to 2, and delivers
      await db
        .update(tenantTaskReminders)
        .set({ leaseExpiresAt: new Date(Date.now() - 1_000) })
        .where(eq(tenantTaskReminders.id, reminder.id));

      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 1,
        cancelled: 0,
        failed: 0,
      });
      const recovered = await readReminder(reminder.id);
      assert.equal(recovered.status, 'SENT');
      assert.equal(recovered.attempts, 2);
      assert.equal(recovered.claimToken, null);
      assert.equal(recovered.leaseExpiresAt, null);

      // Stale worker attempting to overwrite with old claimToken is rejected by CAS
      const staleWrite = await db
        .update(tenantTaskReminders)
        .set({ status: 'FAILED' })
        .where(
          and(
            eq(tenantTaskReminders.id, reminder.id),
            eq(tenantTaskReminders.status, 'PROCESSING'),
            eq(tenantTaskReminders.claimToken, staleToken),
          ),
        )
        .returning({ id: tenantTaskReminders.id });
      assert.equal(staleWrite.length, 0);
      assert.equal((await readReminder(reminder.id)).status, 'SENT');
    },
  );

  await t.test(
    'exhausted abandoned PROCESSING claim transitions to FAILED without delivering',
    async () => {
      const { reminder } = await fixture();
      await db
        .update(tenantTaskReminders)
        .set({
          status: 'PROCESSING',
          attempts: 3,
          claimToken: randomUUID(),
          leaseExpiresAt: new Date(Date.now() - 1_000),
        })
        .where(eq(tenantTaskReminders.id, reminder.id));

      assert.deepEqual(await processDueTaskRemindersForDb(db), {
        sent: 0,
        cancelled: 0,
        failed: 1,
      });
      const row = await readReminder(reminder.id);
      assert.equal(row.status, 'FAILED');
      assert.equal(row.attempts, 3);
      assert.equal(row.sentAt, null);
      assert.equal(row.claimToken, null);
    },
  );

  await t.test('cancellation wins over an in-flight PROCESSING claim', async () => {
    const { task, reminder } = await fixture();
    const activeToken = randomUUID();
    await db
      .update(tenantTaskReminders)
      .set({
        status: 'PROCESSING',
        attempts: 1,
        claimToken: activeToken,
        leaseExpiresAt: new Date(Date.now() + 60_000),
      })
      .where(eq(tenantTaskReminders.id, reminder.id));

    const cancelled = await withTenantTransaction(actor.tenantId, (tx) =>
      tenantTasksV11Repo.cancelReminder(actor.tenantId, task.id, reminder.id, tx),
    );
    assert.equal(cancelled, true);
    assert.equal((await readReminder(reminder.id)).status, 'CANCELLED');

    // Late worker CAS update fails
    const lateAck = await db
      .update(tenantTaskReminders)
      .set({ status: 'SENT', sentAt: new Date() })
      .where(
        and(
          eq(tenantTaskReminders.id, reminder.id),
          eq(tenantTaskReminders.status, 'PROCESSING'),
          eq(tenantTaskReminders.claimToken, activeToken),
        ),
      )
      .returning({ id: tenantTaskReminders.id });
    assert.equal(lateAck.length, 0);
    assert.equal((await readReminder(reminder.id)).status, 'CANCELLED');
  });

  await t.test('retryDelayMs defers re-claim until nextAttemptAt', async (subtest) => {
    const { reminder } = await fixture();
    const failure = mockNotificationInsertFailure(subtest, 'Transient outage for backoff check');

    assert.deepEqual(await processDueTaskRemindersForDb(db, db, 50, { retryDelayMs: 60_000 }), {
      sent: 0,
      cancelled: 0,
      failed: 1,
    });
    failure.mock.restore();

    const pending = await readReminder(reminder.id);
    assert.equal(pending.status, 'PENDING');
    assert.ok(pending.nextAttemptAt && pending.nextAttemptAt.getTime() > Date.now());

    // Immediate poll respects nextAttemptAt
    assert.deepEqual(await processDueTaskRemindersForDb(db), {
      sent: 0,
      cancelled: 0,
      failed: 0,
    });

    // Future poll after nextAttemptAt delivers
    assert.deepEqual(
      await processDueTaskRemindersForDb(db, db, 50, {
        now: new Date(Date.now() + 120_000),
      }),
      { sent: 1, cancelled: 0, failed: 0 },
    );
    assert.equal((await readReminder(reminder.id)).status, 'SENT');
  });
});
