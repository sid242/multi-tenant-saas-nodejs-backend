import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import type {
  AssignTaskDto,
  BulkTaskAssignDto,
  BulkTaskDeleteDto,
  BulkTaskStatusDto,
  CalendarTasksQueryDto,
  CreateTaskCommentDto,
  CreateTaskDto,
  ListTasksQueryDto,
  RestoreTaskDto,
  UpdateTaskCommentDto,
  UpdateTaskDto,
  UpdateTaskScheduleDto,
  UpdateTaskStatusDto,
} from '@/modules/tasks/tasks.dto';

import * as service from './platform-tasks.service';

function actorFrom(req: Request): service.PlatformTaskActor {
  return {
    staffId: req.staff!.id,
    permissions: req.staff!.permissions ?? [],
    requestId: req.id ? String(req.id) : null,
  };
}

export const listTasks = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformTasks(
    req.valid!.query as ListTasksQueryDto,
    actorFrom(req),
  );
  AppResponse.ok(result.items, 'OK', result.meta).send(res);
});

export const getSummary = asyncHandler(async (req: Request, res: Response) => {
  const summary = await service.getPlatformTaskSummary(actorFrom(req));
  AppResponse.ok(summary).send(res);
});

export const getCalendar = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.getPlatformTaskCalendar(
    req.valid!.query as CalendarTasksQueryDto,
    actorFrom(req),
  );
  AppResponse.ok(data).send(res);
});

export const getTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.getPlatformTaskById(String(req.params.taskId), actorFrom(req));
  AppResponse.ok(task).send(res);
});

export const createTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.createPlatformTask(req.valid!.body as CreateTaskDto, actorFrom(req));
  AppResponse.created(task, 'Task created successfully').send(res);
});

export const updateTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.updatePlatformTask(
    String(req.params.taskId),
    req.valid!.body as UpdateTaskDto,
    actorFrom(req),
  );
  AppResponse.ok(task, 'Task updated successfully').send(res);
});

export const deleteTask = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.deletePlatformTask(String(req.params.taskId), actorFrom(req));
  AppResponse.ok(result, 'Task deleted successfully').send(res);
});

export const restoreTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.restorePlatformTask(
    String(req.params.taskId),
    req.valid!.body as RestoreTaskDto,
    actorFrom(req),
  );
  AppResponse.ok(task, 'Task restored successfully').send(res);
});

export const duplicateTask = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.duplicatePlatformTask(String(req.params.taskId), actorFrom(req));
  AppResponse.created(task, 'Task duplicated successfully').send(res);
});

export const updateStatus = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.changePlatformTaskStatus(
    String(req.params.taskId),
    req.valid!.body as UpdateTaskStatusDto,
    actorFrom(req),
  );
  AppResponse.ok(task, 'Task status updated').send(res);
});

export const updateSchedule = asyncHandler(async (req: Request, res: Response) => {
  const task = await service.updatePlatformTaskSchedule(
    String(req.params.taskId),
    req.valid!.body as UpdateTaskScheduleDto,
    actorFrom(req),
  );
  AppResponse.ok(task, 'Task schedule updated').send(res);
});

export const assignTask = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.assignPlatformTask(
    String(req.params.taskId),
    req.valid!.body as AssignTaskDto,
    actorFrom(req),
  );
  AppResponse.ok(result, 'Task assigned successfully').send(res);
});

export const unassignTask = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.unassignPlatformTask(
    String(req.params.taskId),
    String(req.params.memberId),
    actorFrom(req),
  );
  AppResponse.ok(result, 'Task assignee removed').send(res);
});

export const bulkUpdateStatus = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.bulkUpdatePlatformTaskStatus(
    req.valid!.body as BulkTaskStatusDto,
    actorFrom(req),
  );
  AppResponse.ok(result, 'Bulk status update processed').send(res);
});

export const bulkAssign = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.bulkAssignPlatformTasks(
    req.valid!.body as BulkTaskAssignDto,
    actorFrom(req),
  );
  AppResponse.ok(result, 'Bulk assignment processed').send(res);
});

export const bulkDelete = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.bulkDeletePlatformTasks(
    req.valid!.body as BulkTaskDeleteDto,
    actorFrom(req),
  );
  AppResponse.ok(result, 'Bulk deletion processed').send(res);
});

export const listActivity = asyncHandler(async (req: Request, res: Response) => {
  const items = await service.listPlatformTaskActivity(String(req.params.taskId), actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const listComments = asyncHandler(async (req: Request, res: Response) => {
  const items = await service.listPlatformTaskComments(String(req.params.taskId), actorFrom(req));
  AppResponse.ok(items).send(res);
});

export const addComment = asyncHandler(async (req: Request, res: Response) => {
  const comment = await service.addPlatformTaskComment(
    String(req.params.taskId),
    req.valid!.body as CreateTaskCommentDto,
    actorFrom(req),
  );
  AppResponse.created(comment, 'Comment added').send(res);
});

export const updateComment = asyncHandler(async (req: Request, res: Response) => {
  const comment = await service.updatePlatformTaskComment(
    String(req.params.taskId),
    String(req.params.commentId),
    req.valid!.body as UpdateTaskCommentDto,
    actorFrom(req),
  );
  AppResponse.ok(comment, 'Comment updated').send(res);
});

export const deleteComment = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.deletePlatformTaskComment(
    String(req.params.taskId),
    String(req.params.commentId),
    actorFrom(req),
  );
  AppResponse.ok(result, 'Comment deleted').send(res);
});
