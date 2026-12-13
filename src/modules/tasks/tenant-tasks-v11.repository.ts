import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  files,
  tenantTaskAttachments,
  tenantTaskChecklistItems,
  tenantTaskLabelAssignments,
  tenantTaskLabels,
  tenantTaskReminders,
  tenantTaskWatchers,
} from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';

export const tenantTasksV11Repo = {
  // Labels
  async listLabels(tenantId: string, executor: DbExecutor = tenantDb()) {
    return executor
      .select()
      .from(tenantTaskLabels)
      .where(and(eq(tenantTaskLabels.tenantId, tenantId), isNull(tenantTaskLabels.deletedAt)))
      .orderBy(asc(tenantTaskLabels.name));
  },

  async createLabel(
    params: { tenantId: string; name: string; color?: string | null; createdByMemberId: string },
    executor: DbExecutor = tenantDb(),
  ) {
    const [row] = await executor
      .insert(tenantTaskLabels)
      .values({
        tenantId: params.tenantId,
        name: params.name,
        color: params.color ?? null,
        createdByMemberId: params.createdByMemberId,
      })
      .returning();
    return row!;
  },

  async deleteLabel(tenantId: string, labelId: string, executor: DbExecutor = tenantDb()) {
    const rows = await executor
      .update(tenantTaskLabels)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(tenantTaskLabels.tenantId, tenantId),
          eq(tenantTaskLabels.id, labelId),
          isNull(tenantTaskLabels.deletedAt),
        ),
      )
      .returning({ id: tenantTaskLabels.id });
    return rows.length > 0;
  },

  async listTaskLabels(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    return executor
      .select({
        id: tenantTaskLabels.id,
        name: tenantTaskLabels.name,
        color: tenantTaskLabels.color,
      })
      .from(tenantTaskLabelAssignments)
      .innerJoin(tenantTaskLabels, eq(tenantTaskLabelAssignments.labelId, tenantTaskLabels.id))
      .where(
        and(
          eq(tenantTaskLabelAssignments.tenantId, tenantId),
          eq(tenantTaskLabelAssignments.taskId, taskId),
          isNull(tenantTaskLabels.deletedAt),
        ),
      );
  },

  async assignLabel(
    tenantId: string,
    taskId: string,
    labelId: string,
    executor: DbExecutor = tenantDb(),
  ) {
    await executor
      .insert(tenantTaskLabelAssignments)
      .values({ tenantId, taskId, labelId })
      .onConflictDoNothing();
  },

  async unassignLabel(
    tenantId: string,
    taskId: string,
    labelId: string,
    executor: DbExecutor = tenantDb(),
  ) {
    await executor
      .delete(tenantTaskLabelAssignments)
      .where(
        and(
          eq(tenantTaskLabelAssignments.tenantId, tenantId),
          eq(tenantTaskLabelAssignments.taskId, taskId),
          eq(tenantTaskLabelAssignments.labelId, labelId),
        ),
      );
  },

  // Watchers
  async listWatchers(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    return executor
      .select()
      .from(tenantTaskWatchers)
      .where(and(eq(tenantTaskWatchers.tenantId, tenantId), eq(tenantTaskWatchers.taskId, taskId)));
  },

  async addWatcher(
    params: { tenantId: string; taskId: string; memberId: string; addedByMemberId: string },
    executor: DbExecutor = tenantDb(),
  ) {
    const [row] = await executor
      .insert(tenantTaskWatchers)
      .values(params)
      .onConflictDoNothing()
      .returning();
    return row ?? null;
  },

  async removeWatcher(
    tenantId: string,
    taskId: string,
    memberId: string,
    executor: DbExecutor = tenantDb(),
  ) {
    const rows = await executor
      .delete(tenantTaskWatchers)
      .where(
        and(
          eq(tenantTaskWatchers.tenantId, tenantId),
          eq(tenantTaskWatchers.taskId, taskId),
          eq(tenantTaskWatchers.memberId, memberId),
        ),
      )
      .returning({ id: tenantTaskWatchers.id });
    return rows.length > 0;
  },

  // Attachments
  async findTenantFile(tenantId: string, fileId: string, executor: DbExecutor = tenantDb()) {
    const [row] = await executor
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.tenantId, tenantId), eq(files.id, fileId), isNull(files.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async listAttachments(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    return executor
      .select()
      .from(tenantTaskAttachments)
      .where(
        and(
          eq(tenantTaskAttachments.tenantId, tenantId),
          eq(tenantTaskAttachments.taskId, taskId),
          isNull(tenantTaskAttachments.deletedAt),
        ),
      )
      .orderBy(desc(tenantTaskAttachments.createdAt));
  },

  async createAttachment(
    params: {
      tenantId: string;
      taskId: string;
      uploadedByMemberId: string;
      fileId?: string | null;
      fileName: string;
      mimeType: string;
      fileSize: number;
    },
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .insert(tenantTaskAttachments)
      .values({
        tenantId: params.tenantId,
        taskId: params.taskId,
        uploadedByMemberId: params.uploadedByMemberId,
        fileId: params.fileId ?? null,
        fileName: params.fileName,
        mimeType: params.mimeType,
        fileSize: params.fileSize,
      })
      .returning();
    return row!;
  },

  async deleteAttachment(
    tenantId: string,
    taskId: string,
    attachmentId: string,
    executor: DbExecutor,
  ) {
    const rows = await executor
      .update(tenantTaskAttachments)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(tenantTaskAttachments.tenantId, tenantId),
          eq(tenantTaskAttachments.id, attachmentId),
          eq(tenantTaskAttachments.taskId, taskId),
          isNull(tenantTaskAttachments.deletedAt),
        ),
      )
      .returning({ id: tenantTaskAttachments.id });
    return rows.length > 0;
  },

  // Checklist Items
  async listChecklist(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    return executor
      .select()
      .from(tenantTaskChecklistItems)
      .where(
        and(
          eq(tenantTaskChecklistItems.tenantId, tenantId),
          eq(tenantTaskChecklistItems.taskId, taskId),
        ),
      )
      .orderBy(asc(tenantTaskChecklistItems.position), asc(tenantTaskChecklistItems.createdAt));
  },

  async createChecklistItem(
    params: { tenantId: string; taskId: string; title: string; position?: number },
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .insert(tenantTaskChecklistItems)
      .values({
        tenantId: params.tenantId,
        taskId: params.taskId,
        title: params.title,
        position: params.position ?? 0,
      })
      .returning();
    return row!;
  },

  async updateChecklistItem(
    tenantId: string,
    taskId: string,
    itemId: string,
    patch: {
      title?: string;
      isCompleted?: boolean;
      position?: number;
      completedByMemberId?: string | null;
      completedAt?: Date | null;
    },
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .update(tenantTaskChecklistItems)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(tenantTaskChecklistItems.tenantId, tenantId),
          eq(tenantTaskChecklistItems.taskId, taskId),
          eq(tenantTaskChecklistItems.id, itemId),
        ),
      )
      .returning();
    return row ?? null;
  },

  async deleteChecklistItem(
    tenantId: string,
    taskId: string,
    itemId: string,
    executor: DbExecutor,
  ) {
    const rows = await executor
      .delete(tenantTaskChecklistItems)
      .where(
        and(
          eq(tenantTaskChecklistItems.tenantId, tenantId),
          eq(tenantTaskChecklistItems.taskId, taskId),
          eq(tenantTaskChecklistItems.id, itemId),
        ),
      )
      .returning({ id: tenantTaskChecklistItems.id });
    return rows.length > 0;
  },

  // Reminders (DB-polled source of truth)
  async listReminders(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    return executor
      .select()
      .from(tenantTaskReminders)
      .where(
        and(eq(tenantTaskReminders.tenantId, tenantId), eq(tenantTaskReminders.taskId, taskId)),
      )
      .orderBy(asc(tenantTaskReminders.remindAt));
  },

  async createReminder(
    params: {
      tenantId: string;
      taskId: string;
      recipientMemberId: string;
      remindAt: Date;
      channel: 'IN_APP' | 'EMAIL';
      dedupeKey: string;
    },
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .insert(tenantTaskReminders)
      .values(params)
      .onConflictDoNothing()
      .returning();
    return row ?? null;
  },

  async cancelReminder(tenantId: string, taskId: string, reminderId: string, executor: DbExecutor) {
    const rows = await executor
      .update(tenantTaskReminders)
      .set({
        status: 'CANCELLED',
        cancelledAt: new Date(),
        claimToken: null,
        leaseExpiresAt: null,
        nextAttemptAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(tenantTaskReminders.tenantId, tenantId),
          eq(tenantTaskReminders.taskId, taskId),
          eq(tenantTaskReminders.id, reminderId),
          inArray(tenantTaskReminders.status, ['PENDING', 'PROCESSING']),
        ),
      )
      .returning({ id: tenantTaskReminders.id });
    return rows.length > 0;
  },

  async cancelPendingRemindersForTask(tenantId: string, taskId: string, executor: DbExecutor) {
    await executor
      .update(tenantTaskReminders)
      .set({
        status: 'CANCELLED',
        cancelledAt: new Date(),
        claimToken: null,
        leaseExpiresAt: null,
        nextAttemptAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(tenantTaskReminders.tenantId, tenantId),
          eq(tenantTaskReminders.taskId, taskId),
          inArray(tenantTaskReminders.status, ['PENDING', 'PROCESSING']),
        ),
      );
  },
};
