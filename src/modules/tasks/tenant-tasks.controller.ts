import type { Request, Response } from 'express';

import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import type {
  AddTaskWatcherDto,
  AssignTaskDto,
  AttachTaskFileDto,
  BulkTaskAssignDto,
  BulkTaskDeleteDto,
  BulkTaskStatusDto,
  CalendarTasksQueryDto,
  CreateChecklistItemDto,
  CreateTaskCommentDto,
  CreateTaskDto,
  CreateTaskLabelDto,
  CreateTaskReminderDto,
  ListTasksQueryDto,
  RestoreTaskDto,
  UpdateChecklistItemDto,
  UpdateTaskCommentDto,
  UpdateTaskDto,
  UpdateTaskScheduleDto,
  UpdateTaskStatusDto,
} from './tasks.dto';
import * as v11Service from './tenant-tasks-v11.service';
import * as service from './tenant-tasks.service';

async function actorFrom(req: Request): Promise<service.TenantTaskActor> {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const memberId =
    req.actorContext?.memberId ?? (await resolveActorMemberId(tenantId, userId, tenantDb()));
  if (!memberId) {
    throw AppError.forbidden('Active tenant membership required');
  }

  return {
    tenantId,
    userId,
    memberId,
    permissions: req.permissions ?? [],
    departmentIds: req.actorContext?.departmentIds ?? [],
    impersonatorUserId: req.impersonator?.userId ?? null,
    requestId: req.id ? String(req.id) : null,
  };
}

export const listTasks = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listTenantTasks(
    req.valid!.query as ListTasksQueryDto,
    await actorFrom(req),
  );
  AppResponse.ok(result.items, 'OK', result.meta).send(res);
});

export const getFormOptions = asyncHandler(async (req: Request, res: Response) => {
  const options = await service.getTenantTaskFormOptions(req.tenant!.id);
  AppResponse.ok(options).send(res);
});

export const getSummary = asyncHandler(async (req: Request, res: Response) => {
  const summary = await service.getTenantTaskSummary(await actorFrom(req));
  AppResponse.ok(summary).send(res);
});

export const getCalendar = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.getTenantTaskCalendar(
    req.valid!.query as CalendarTasksQueryDto,
    await actorFrom(req),
  );
  AppResponse.ok(data).send(res);
});

export const getTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.getTenantTaskById(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(task).send(res);
});

export const createTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.createTenantTask(
    req.valid!.body as CreateTaskDto,
    await actorFrom(req),
  );
  AppResponse.created(task, 'Task created successfully').send(res);
});

export const updateTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.updateTenantTask(
    String(req.params.taskId),
    req.valid!.body as UpdateTaskDto,
    await actorFrom(req),
  );
  AppResponse.ok(task, 'Task updated successfully').send(res);
});

export const deleteTask = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.deleteTenantTask(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(result, 'Task deleted successfully').send(res);
});

export const restoreTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.restoreTenantTask(
    String(req.params.taskId),
    req.valid!.body as RestoreTaskDto,
    await actorFrom(req),
  );
  AppResponse.ok(task, 'Task restored successfully').send(res);
});

export const duplicateTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.duplicateTenantTask(String(req.params.taskId), await actorFrom(req));
  AppResponse.created(task, 'Task duplicated successfully').send(res);
});

export const updateStatus = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.changeTenantTaskStatus(
    String(req.params.taskId),
    req.valid!.body as UpdateTaskStatusDto,
    await actorFrom(req),
  );
  AppResponse.ok(task, 'Task status updated').send(res);
});

export const updateSchedule = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.updateTenantTaskSchedule(
    String(req.params.taskId),
    req.valid!.body as UpdateTaskScheduleDto,
    await actorFrom(req),
  );
  AppResponse.ok(task, 'Task schedule updated').send(res);
});

export const assignTask = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.assignTenantTask(
    String(req.params.taskId),
    req.valid!.body as AssignTaskDto,
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Task assigned successfully').send(res);
});

export const unassignTask = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.unassignTenantTask(
    String(req.params.taskId),
    String(req.params.memberId),
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Task assignee removed').send(res);
});

export const bulkUpdateStatus = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.bulkUpdateTenantTaskStatus(
    req.valid!.body as BulkTaskStatusDto,
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Bulk status update processed').send(res);
});

export const bulkAssign = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.bulkAssignTenantTasks(
    req.valid!.body as BulkTaskAssignDto,
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Bulk assignment processed').send(res);
});

export const bulkDelete = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.bulkDeleteTenantTasks(
    req.valid!.body as BulkTaskDeleteDto,
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Bulk deletion processed').send(res);
});

export const listActivity = asyncHandler(async (req: Request, res: Response) => {
  const items = await service.listTenantTaskActivity(
    String(req.params.taskId),
    await actorFrom(req),
  );
  AppResponse.ok(items).send(res);
});

export const listComments = asyncHandler(async (req: Request, res: Response) => {
  const items = await service.listTenantTaskComments(
    String(req.params.taskId),
    await actorFrom(req),
  );
  AppResponse.ok(items).send(res);
});

export const addComment = asyncHandler(async (req: Request, res: Response) => {
  const comment = await service.addTenantTaskComment(
    String(req.params.taskId),
    req.valid!.body as CreateTaskCommentDto,
    await actorFrom(req),
  );
  AppResponse.created(comment, 'Comment added').send(res);
});

export const updateComment = asyncHandler(async (req: Request, res: Response) => {
  const comment = await service.updateTenantTaskComment(
    String(req.params.taskId),
    String(req.params.commentId),
    req.valid!.body as UpdateTaskCommentDto,
    await actorFrom(req),
  );
  AppResponse.ok(comment, 'Comment updated').send(res);
});

export const deleteComment = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.deleteTenantTaskComment(
    String(req.params.taskId),
    String(req.params.commentId),
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Comment deleted').send(res);
});

// v1.1 Labels, Watchers, Attachments, Checklist, Reminders
export const listLabels = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.listLabels(await actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const createLabel = asyncHandler(async (req: Request, res: Response) => {
  const label = await v11Service.createLabel(
    req.valid!.body as CreateTaskLabelDto,
    await actorFrom(req),
  );
  AppResponse.created(label, 'Label created').send(res);
});

export const deleteLabel = asyncHandler(async (req: Request, res: Response) => {
  const result = await v11Service.deleteLabel(String(req.params.labelId), await actorFrom(req));
  AppResponse.ok(result, 'Label deleted').send(res);
});

export const listTaskLabels = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.listTaskLabels(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const assignLabel = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.assignLabelToTask(
    String(req.params.taskId),
    String(req.params.labelId),
    await actorFrom(req),
  );
  AppResponse.ok(items, 'Label assigned').send(res);
});

export const unassignLabel = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.removeLabelFromTask(
    String(req.params.taskId),
    String(req.params.labelId),
    await actorFrom(req),
  );
  AppResponse.ok(items, 'Label removed').send(res);
});

export const listWatchers = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.listWatchers(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const addWatcher = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.addWatcher(
    String(req.params.taskId),
    req.valid!.body as AddTaskWatcherDto,
    await actorFrom(req),
  );
  AppResponse.created(items, 'Watcher added').send(res);
});

export const removeWatcher = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.removeWatcher(
    String(req.params.taskId),
    String(req.params.memberId),
    await actorFrom(req),
  );
  AppResponse.ok(items, 'Watcher removed').send(res);
});

export const listAttachments = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.listAttachments(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const addAttachment = asyncHandler(async (req: Request, res: Response) => {
  const attachment = await v11Service.addAttachment(
    String(req.params.taskId),
    req.valid!.body as AttachTaskFileDto,
    await actorFrom(req),
  );
  AppResponse.created(attachment, 'Attachment added').send(res);
});

export const deleteAttachment = asyncHandler(async (req: Request, res: Response) => {
  const result = await v11Service.deleteAttachment(
    String(req.params.taskId),
    String(req.params.attachmentId),
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Attachment deleted').send(res);
});

export const listChecklist = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.listChecklist(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const addChecklistItem = asyncHandler(async (req: Request, res: Response) => {
  const item = await v11Service.addChecklistItem(
    String(req.params.taskId),
    req.valid!.body as CreateChecklistItemDto,
    await actorFrom(req),
  );
  AppResponse.created(item, 'Checklist item added').send(res);
});

export const updateChecklistItem = asyncHandler(async (req: Request, res: Response) => {
  const item = await v11Service.updateChecklistItem(
    String(req.params.taskId),
    String(req.params.itemId),
    req.valid!.body as UpdateChecklistItemDto,
    await actorFrom(req),
  );
  AppResponse.ok(item, 'Checklist item updated').send(res);
});

export const deleteChecklistItem = asyncHandler(async (req: Request, res: Response) => {
  const result = await v11Service.deleteChecklistItem(
    String(req.params.taskId),
    String(req.params.itemId),
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Checklist item deleted').send(res);
});

export const listReminders = asyncHandler(async (req: Request, res: Response) => {
  const items = await v11Service.listReminders(String(req.params.taskId), await actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const createReminder = asyncHandler(async (req: Request, res: Response) => {
  const reminder = await v11Service.createReminder(
    String(req.params.taskId),
    req.valid!.body as CreateTaskReminderDto,
    await actorFrom(req),
  );
  AppResponse.created(reminder, 'Reminder scheduled').send(res);
});

export const cancelReminder = asyncHandler(async (req: Request, res: Response) => {
  const result = await v11Service.cancelReminder(
    String(req.params.taskId),
    String(req.params.reminderId),
    await actorFrom(req),
  );
  AppResponse.ok(result, 'Reminder cancelled').send(res);
});
