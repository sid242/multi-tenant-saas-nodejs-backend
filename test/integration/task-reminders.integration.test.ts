import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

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

  await t.test(
    'a persistence outage retries, then delivers once with a workspace task link',
    async (subtest) => {
      const { task, reminder } = await fixture();
      const originalInsert = db.insert.bind(db);
      const failure = subtest.mock.method(
        db,
        'insert',
        (table: Parameters<typeof db.insert>[0]) => {
          if (table === notifications) throw new Error('Fixture reminder notification unavailable');
          return originalInsert(table);
        },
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
      const originalInsert = db.insert.bind(db);
      subtest.mock.method(db, 'insert', (table: Parameters<typeof db.insert>[0]) => {
        if (table === notifications) throw new Error('Fixture reminder persistent outage');
        return originalInsert(table);
      });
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
});
