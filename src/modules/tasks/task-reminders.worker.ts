import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';

import type { Database } from '@/config/db';
import { env } from '@/config/env';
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

export interface ProcessTaskRemindersOptions {
  leaseMs?: number;
  retryDelayMs?: number;
  now?: Date;
}

const MAX_REMINDER_ATTEMPTS = 3;

/**
 * Polls due PENDING reminders and expired PROCESSING claims in a single database handle using
 * FOR UPDATE SKIP LOCKED with fenced claim tokens and lease expiry, validates that the task is still
 * active and the recipient member is ACTIVE, dispatches notifications via `notify()`, and performs
 * compare-and-set status transitions.
 */
export async function processDueTaskRemindersForDb(
  dbExec: Database,
  centralDb: Database = primaryDbHandle(),
  batchSize = 50,
  options: ProcessTaskRemindersOptions = {},
): Promise<ProcessTaskRemindersResult> {
  const now = options.now ?? new Date();
  const leaseMs = options.leaseMs ?? env.TASK_REMINDER_LEASE_MS;
  const retryDelayMs = options.retryDelayMs ?? env.TASK_REMINDER_RETRY_DELAY_MS;

  let failed = 0;

  const claimed = await dbExec.transaction(async (tx) => {
    const dueRows = await tx
      .select()
      .from(tenantTaskReminders)
      .where(
        or(
          and(
            eq(tenantTaskReminders.status, 'PENDING'),
            lte(tenantTaskReminders.remindAt, now),
            or(
              isNull(tenantTaskReminders.nextAttemptAt),
              lte(tenantTaskReminders.nextAttemptAt, now),
            ),
          ),
          and(
            eq(tenantTaskReminders.status, 'PROCESSING'),
            isNotNull(tenantTaskReminders.leaseExpiresAt),
            lte(tenantTaskReminders.leaseExpiresAt, now),
          ),
        ),
      )
      .orderBy(asc(tenantTaskReminders.remindAt))
      .limit(batchSize)
      .for('update', { skipLocked: true });

    if (dueRows.length === 0) {
      return [];
    }

    const exhaustedIds = dueRows
      .filter((r) => r.attempts >= MAX_REMINDER_ATTEMPTS)
      .map((r) => r.id);
    if (exhaustedIds.length > 0) {
      await tx
        .update(tenantTaskReminders)
        .set({
          status: 'FAILED',
          claimToken: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          updatedAt: now,
        })
        .where(inArray(tenantTaskReminders.id, exhaustedIds));
      failed += exhaustedIds.length;
    }

    const claimableRows = dueRows.filter((r) => r.attempts < MAX_REMINDER_ATTEMPTS);
    if (claimableRows.length === 0) {
      return [];
    }

    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const updatedRows: typeof claimableRows = [];
    for (const row of claimableRows) {
      const claimToken = randomUUID();
      const [updated] = await tx
        .update(tenantTaskReminders)
        .set({
          status: 'PROCESSING',
          attempts: sql`${tenantTaskReminders.attempts} + 1`,
          claimToken,
          leaseExpiresAt,
          nextAttemptAt: null,
          updatedAt: now,
        })
        .where(eq(tenantTaskReminders.id, row.id))
        .returning();
      if (updated) {
        updatedRows.push(updated);
      }
    }

    return updatedRows;
  });

  if (claimed.length === 0) {
    return { sent: 0, cancelled: 0, failed };
  }

  let sent = 0;
  let cancelled = 0;

  for (const reminder of claimed) {
    const claimToken = reminder.claimToken;
    if (!claimToken) continue;

    const fencedMatch = and(
      eq(tenantTaskReminders.id, reminder.id),
      eq(tenantTaskReminders.status, 'PROCESSING'),
      eq(tenantTaskReminders.claimToken, claimToken),
    );

    try {
      if (reminder.leaseExpiresAt && Date.now() > reminder.leaseExpiresAt.getTime()) {
        logger.warn(
          { reminderId: reminder.id, taskId: reminder.taskId, tenantId: reminder.tenantId },
          'Task reminder lease expired before dispatch; stopping stale worker',
        );
        continue;
      }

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
        const res = await dbExec
          .update(tenantTaskReminders)
          .set({
            status: 'CANCELLED',
            cancelledAt: new Date(),
            claimToken: null,
            leaseExpiresAt: null,
            nextAttemptAt: null,
            updatedAt: new Date(),
          })
          .where(fencedMatch)
          .returning({ id: tenantTaskReminders.id });
        if (res.length > 0) cancelled += 1;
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
        const res = await dbExec
          .update(tenantTaskReminders)
          .set({
            status: 'CANCELLED',
            cancelledAt: new Date(),
            claimToken: null,
            leaseExpiresAt: null,
            nextAttemptAt: null,
            updatedAt: new Date(),
          })
          .where(fencedMatch)
          .returning({ id: tenantTaskReminders.id });
        if (res.length > 0) cancelled += 1;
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

      const res = await dbExec
        .update(tenantTaskReminders)
        .set({
          status: 'SENT',
          sentAt: new Date(),
          claimToken: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          updatedAt: new Date(),
        })
        .where(fencedMatch)
        .returning({ id: tenantTaskReminders.id });
      if (res.length > 0) {
        sent += 1;
      } else {
        logger.warn(
          { reminderId: reminder.id, taskId: reminder.taskId },
          'Task reminder claim lost before SENT acknowledgement',
        );
      }
    } catch (err) {
      const nextStatus = reminder.attempts >= MAX_REMINDER_ATTEMPTS ? 'FAILED' : 'PENDING';
      const nextAttemptAt =
        nextStatus === 'PENDING' && retryDelayMs > 0 ? new Date(Date.now() + retryDelayMs) : null;
      logger.warn(
        { err, reminderId: reminder.id, taskId: reminder.taskId, tenantId: reminder.tenantId },
        'Failed to dispatch task reminder',
      );
      const res = await dbExec
        .update(tenantTaskReminders)
        .set({
          status: nextStatus,
          claimToken: null,
          leaseExpiresAt: null,
          nextAttemptAt,
          updatedAt: new Date(),
        })
        .where(fencedMatch)
        .returning({ id: tenantTaskReminders.id });
      if (res.length > 0) {
        failed += 1;
      }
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
