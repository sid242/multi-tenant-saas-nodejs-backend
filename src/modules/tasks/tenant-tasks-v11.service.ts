import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';

import type { TaskVisibility } from './task.constants';
import type {
  AddTaskWatcherDto,
  AttachTaskFileDto,
  CreateChecklistItemDto,
  CreateTaskLabelDto,
  CreateTaskReminderDto,
  UpdateChecklistItemDto,
} from './tasks.dto';
import { canActOnTenantTask, validateTenantMemberAssignees } from './tasks.policy';
import { tenantTasksV11Repo } from './tenant-tasks-v11.repository';
import { tenantTasksRepo } from './tenant-tasks.repository';
import type { TenantTaskActor } from './tenant-tasks.service';

async function requireVisibleTaskForMutation(
  taskId: string,
  actor: TenantTaskActor,
  action: 'read' | 'update' | 'assign',
) {
  const task = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!task) throw AppError.notFound('Task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: task.visibility as TaskVisibility,
      departmentId: task.departmentId,
      createdByMemberId: task.createdByMemberId,
      actor,
      isAssignee,
      action,
    })
  ) {
    throw AppError.forbidden('You do not have permission to perform this action');
  }
  return task;
}

// Labels
export async function listLabels(actor: TenantTaskActor) {
  return tenantTasksV11Repo.listLabels(actor.tenantId);
}

export async function createLabel(dto: CreateTaskLabelDto, actor: TenantTaskActor) {
  return tenantTasksV11Repo.createLabel({
    tenantId: actor.tenantId,
    name: dto.name,
    color: dto.color ?? null,
    createdByMemberId: actor.memberId,
  });
}

export async function deleteLabel(labelId: string, actor: TenantTaskActor) {
  const deleted = await tenantTasksV11Repo.deleteLabel(actor.tenantId, labelId);
  if (!deleted) throw AppError.notFound('Label not found');
  return { deleted: true, id: labelId };
}

export async function listTaskLabels(taskId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'read');
  return tenantTasksV11Repo.listTaskLabels(actor.tenantId, taskId);
}

export async function assignLabelToTask(taskId: string, labelId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  await tenantTasksV11Repo.assignLabel(actor.tenantId, taskId, labelId);
  return tenantTasksV11Repo.listTaskLabels(actor.tenantId, taskId);
}

export async function removeLabelFromTask(taskId: string, labelId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  await tenantTasksV11Repo.unassignLabel(actor.tenantId, taskId, labelId);
  return tenantTasksV11Repo.listTaskLabels(actor.tenantId, taskId);
}

// Watchers
export async function listWatchers(taskId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'read');
  return tenantTasksV11Repo.listWatchers(actor.tenantId, taskId);
}

export async function addWatcher(taskId: string, dto: AddTaskWatcherDto, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  await validateTenantMemberAssignees(actor.tenantId, [dto.memberId]);
  await tenantTasksV11Repo.addWatcher({
    tenantId: actor.tenantId,
    taskId,
    memberId: dto.memberId,
    addedByMemberId: actor.memberId,
  });
  return tenantTasksV11Repo.listWatchers(actor.tenantId, taskId);
}

export async function removeWatcher(taskId: string, memberId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  await tenantTasksV11Repo.removeWatcher(actor.tenantId, taskId, memberId);
  return tenantTasksV11Repo.listWatchers(actor.tenantId, taskId);
}

// Attachments
export async function listAttachments(taskId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'read');
  return tenantTasksV11Repo.listAttachments(actor.tenantId, taskId);
}

export async function addAttachment(
  taskId: string,
  dto: AttachTaskFileDto,
  actor: TenantTaskActor,
) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  if (dto.fileId) {
    const file = await tenantTasksV11Repo.findTenantFile(actor.tenantId, dto.fileId);
    if (!file) throw AppError.badRequest('Referenced file does not exist in this workspace');
  }
  return withTenantTransaction(actor.tenantId, async (tx) => {
    const attachment = await tenantTasksV11Repo.createAttachment(
      {
        tenantId: actor.tenantId,
        taskId,
        uploadedByMemberId: actor.memberId,
        fileId: dto.fileId ?? null,
        fileName: dto.fileName,
        mimeType: dto.mimeType,
        fileSize: dto.fileSize,
      },
      tx,
    );
    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType: 'TASK_ATTACHMENT_ADDED',
        newValue: { attachmentId: attachment.id, fileName: attachment.fileName },
        requestId: actor.requestId,
      },
      tx,
    );
    return attachment;
  });
}

export async function deleteAttachment(
  taskId: string,
  attachmentId: string,
  actor: TenantTaskActor,
) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  const deleted = await withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksV11Repo.deleteAttachment(actor.tenantId, taskId, attachmentId, tx),
  );
  if (!deleted) throw AppError.notFound('Attachment not found');
  return { deleted: true, id: attachmentId };
}

// Checklist Items
export async function listChecklist(taskId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'read');
  return tenantTasksV11Repo.listChecklist(actor.tenantId, taskId);
}

export async function addChecklistItem(
  taskId: string,
  dto: CreateChecklistItemDto,
  actor: TenantTaskActor,
) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  return withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksV11Repo.createChecklistItem(
      { tenantId: actor.tenantId, taskId, title: dto.title, position: dto.position },
      tx,
    ),
  );
}

export async function updateChecklistItem(
  taskId: string,
  itemId: string,
  dto: UpdateChecklistItemDto,
  actor: TenantTaskActor,
) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  const updated = await withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksV11Repo.updateChecklistItem(
      actor.tenantId,
      taskId,
      itemId,
      {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.position !== undefined ? { position: dto.position } : {}),
        ...(dto.isCompleted !== undefined
          ? {
              isCompleted: dto.isCompleted,
              completedByMemberId: dto.isCompleted ? actor.memberId : null,
              completedAt: dto.isCompleted ? new Date() : null,
            }
          : {}),
      },
      tx,
    ),
  );
  if (!updated) throw AppError.notFound('Checklist item not found');
  return updated;
}

export async function deleteChecklistItem(taskId: string, itemId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  const deleted = await withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksV11Repo.deleteChecklistItem(actor.tenantId, taskId, itemId, tx),
  );
  if (!deleted) throw AppError.notFound('Checklist item not found');
  return { deleted: true, id: itemId };
}

// Reminders (DB-polled)
export async function listReminders(taskId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'read');
  return tenantTasksV11Repo.listReminders(actor.tenantId, taskId);
}

export async function createReminder(
  taskId: string,
  dto: CreateTaskReminderDto,
  actor: TenantTaskActor,
) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  const recipientMemberId = dto.recipientMemberId ?? actor.memberId;
  if (recipientMemberId !== actor.memberId) {
    await validateTenantMemberAssignees(actor.tenantId, [recipientMemberId]);
  }
  const dedupeKey = `tenant:${actor.tenantId}:${taskId}:${recipientMemberId}:${dto.channel}:${dto.remindAt.getTime()}`;
  const reminder = await withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksV11Repo.createReminder(
      {
        tenantId: actor.tenantId,
        taskId,
        recipientMemberId,
        remindAt: dto.remindAt,
        channel: dto.channel,
        dedupeKey,
      },
      tx,
    ),
  );
  return reminder ?? { dedupeKey, status: 'PENDING' };
}

export async function cancelReminder(taskId: string, reminderId: string, actor: TenantTaskActor) {
  await requireVisibleTaskForMutation(taskId, actor, 'update');
  const cancelled = await withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksV11Repo.cancelReminder(actor.tenantId, taskId, reminderId, tx),
  );
  if (!cancelled) throw AppError.notFound('Pending reminder not found');
  return { cancelled: true, id: reminderId };
}
