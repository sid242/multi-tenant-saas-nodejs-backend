import { and, asc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';

import type { Database } from '@/config/db';
import { logger } from '@/config/logger';
import { tenantMembers, tenants, tenantTaskReminders, tenantTasks } from '@/db/schema';
import { primaryDbHandle } from '@/db/tenancy/context';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { notify } from '@/modules/notifications/notifications.service';

export interface ProcessTaskRemindersResult {
  sent: number;
  cancelled: number;
  failed: number;
}

const MAX_REMINDER_ATTEMPTS = 3;

/**
 * Polls due PENDING reminders in a single database handle using FOR UPDATE SKIP LOCKED,
 * validates that the task is still active and the recipient member is ACTIVE,
 * dispatches notifications via `notify()`, and updates reminder status.
 */
export async function processDueTaskRemindersForDb(
  dbExec: Database,
  centralDb: Database = primaryDbHandle(),
  batchSize = 50,
): Promise<ProcessTaskRemindersResult> {
  const now = new Date();
  const claimed = await dbExec.transaction(async (tx) => {
    const dueRows = await tx
      .select()
      .from(tenantTaskReminders)
      .where(and(eq(tenantTaskReminders.status, 'PENDING'), lte(tenantTaskReminders.remindAt, now)))
      .orderBy(asc(tenantTaskReminders.remindAt))
      .limit(batchSize)
      .for('update', { skipLocked: true });

    if (dueRows.length === 0) {
      return [];
    }

    const ids = dueRows.map((r) => r.id);
    await tx
      .update(tenantTaskReminders)
      .set({
        status: 'PROCESSING',
        attempts: sql`${tenantTaskReminders.attempts} + 1`,
        updatedAt: now,
      })
      .where(inArray(tenantTaskReminders.id, ids));

    return dueRows;
  });

  if (claimed.length === 0) {
    return { sent: 0, cancelled: 0, failed: 0 };
  }

  let sent = 0;
  let cancelled = 0;
  let failed = 0;

  for (const reminder of claimed) {
    try {
      const [task] = await dbExec
        .select({
          id: tenantTasks.id,
          title: tenantTasks.title,
          status: tenantTasks.status,
          dueDate: tenantTasks.dueDate,
          deletedAt: tenantTasks.deletedAt,
        })
        .from(tenantTasks)
        .where(
          and(
            eq(tenantTasks.id, reminder.taskId),
            eq(tenantTasks.tenantId, reminder.tenantId),
            isNull(tenantTasks.deletedAt),
          ),
        )
        .limit(1);

      if (!task || task.status === 'COMPLETED' || task.status === 'CANCELLED') {
        await dbExec
          .update(tenantTaskReminders)
          .set({
            status: 'CANCELLED',
            cancelledAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(tenantTaskReminders.id, reminder.id));
        cancelled += 1;
        continue;
      }

      const [member] = await centralDb
        .select({
          id: tenantMembers.id,
          userId: tenantMembers.userId,
        })
        .from(tenantMembers)
        .where(
          and(
            eq(tenantMembers.id, reminder.recipientMemberId),
            eq(tenantMembers.tenantId, reminder.tenantId),
            eq(tenantMembers.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (!member) {
        await dbExec
          .update(tenantTaskReminders)
          .set({
            status: 'CANCELLED',
            cancelledAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(tenantTaskReminders.id, reminder.id));
        cancelled += 1;
        continue;
      }

      const [tenant] = await centralDb
        .select({ slug: tenants.slug })
        .from(tenants)
        .where(eq(tenants.id, reminder.tenantId))
        .limit(1);
      if (!tenant) throw new Error('Task reminder workspace is unavailable');

      await notify({
        tenantId: reminder.tenantId,
        recipients: [{ userId: member.userId, memberId: member.id }],
        type: 'task.reminder',
        title: `Reminder: ${task.title}`,
        body: task.dueDate
          ? `Task "${task.title}" is due ${task.dueDate}`
          : `Reminder for task "${task.title}"`,
        link: `/w/${encodeURIComponent(tenant.slug)}/tasks?taskId=${encodeURIComponent(task.id)}`,
        dedupeKey: `task-reminder:${reminder.dedupeKey}`,
        throwOnError: true,
        data: {
          taskId: task.id,
          reminderId: reminder.id,
          channel: reminder.channel,
        },
      });

      await dbExec
        .update(tenantTaskReminders)
        .set({
          status: 'SENT',
          sentAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(tenantTaskReminders.id, reminder.id));
      sent += 1;
    } catch (err) {
      failed += 1;
      const nextAttempts = reminder.attempts + 1;
      const nextStatus = nextAttempts >= MAX_REMINDER_ATTEMPTS ? 'FAILED' : 'PENDING';
      logger.warn(
        { err, reminderId: reminder.id, taskId: reminder.taskId, tenantId: reminder.tenantId },
        'Failed to dispatch task reminder',
      );
      await dbExec
        .update(tenantTaskReminders)
        .set({
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(tenantTaskReminders.id, reminder.id));
    }
  }

  return { sent, cancelled, failed };
}

/**
 * Processes due task reminders across the shared primary database and any active dedicated tenant databases.
 */
export async function processDueTaskReminders(): Promise<ProcessTaskRemindersResult> {
  const centralDb = primaryDbHandle();
  const total: ProcessTaskRemindersResult = { sent: 0, cancelled: 0, failed: 0 };

  const sharedRes = await processDueTaskRemindersForDb(centralDb, centralDb);
  total.sent += sharedRes.sent;
  total.cancelled += sharedRes.cancelled;
  total.failed += sharedRes.failed;

  const dedicatedTenants = await centralDb
    .select({
      id: tenants.id,
    })
    .from(tenants)
    .where(and(eq(tenants.status, 'ACTIVE'), eq(tenants.databaseMode, 'dedicated')));

  for (const tenant of dedicatedTenants) {
    try {
      const tenantDbExec = await getTenantDb(tenant.id);
      const res = await processDueTaskRemindersForDb(tenantDbExec, centralDb);
      total.sent += res.sent;
      total.cancelled += res.cancelled;
      total.failed += res.failed;
    } catch (err) {
      logger.error(
        { err, tenantId: tenant.id },
        'Task reminder polling failed for dedicated tenant',
      );
      total.failed += 1;
    }
  }

  return total;
}
