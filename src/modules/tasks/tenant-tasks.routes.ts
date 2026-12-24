import { Router } from 'express';

import { tenantLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requireAnyPermission, requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

import { TASK_PERMISSION_KEYS } from './task.constants';
import * as dto from './tasks.dto';
import * as controller from './tenant-tasks.controller';
import { tenantTasksRepo } from './tenant-tasks.repository';

const router: Router = Router();

router.use(requireAuth, requireTenant);

const loadTaskResource = async (req: import('express').Request) => {
  const task = await tenantTasksRepo.findById(req.tenant!.id, String(req.params.taskId));
  return (task ?? null) as Record<string, unknown> | null;
};

router.get(
  '/',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  requireResourcePolicy({ resource: 'tasks', action: 'read' }),
  validate({ query: dto.listTasksQueryDto }),
  controller.listTasks,
);
router.get(
  '/form-options',
  requireAnyPermission([
    TASK_PERMISSION_KEYS.READ,
    TASK_PERMISSION_KEYS.CREATE,
    TASK_PERMISSION_KEYS.UPDATE,
    TASK_PERMISSION_KEYS.ASSIGN,
  ]),
  controller.getFormOptions,
);
router.get(
  '/summary',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  requireResourcePolicy({ resource: 'tasks', action: 'read' }),
  controller.getSummary,
);
router.get(
  '/calendar',
  tenantLimiter,
  requirePermission(TASK_PERMISSION_KEYS.READ),
  requireResourcePolicy({ resource: 'tasks', action: 'read' }),
  validate({ query: dto.calendarTasksQueryDto }),
  controller.getCalendar,
);
router.get('/labels', requirePermission(TASK_PERMISSION_KEYS.READ), controller.listLabels);
router.post(
  '/labels',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ body: dto.createTaskLabelDto }),
  controller.createLabel,
);
router.delete(
  '/labels/:labelId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.labelIdParamDto }),
  controller.deleteLabel,
);
router.post(
  '/bulk/status',
  tenantLimiter,
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  requireResourcePolicy({ resource: 'tasks', action: 'update' }),
  validate({ body: dto.bulkTaskStatusDto }),
  controller.bulkUpdateStatus,
);
router.post(
  '/bulk/assign',
  tenantLimiter,
  requirePermission(TASK_PERMISSION_KEYS.ASSIGN),
  requireResourcePolicy({ resource: 'tasks', action: 'assign' }),
  validate({ body: dto.bulkTaskAssignDto }),
  controller.bulkAssign,
);
router.post(
  '/bulk/delete',
  tenantLimiter,
  requirePermission(TASK_PERMISSION_KEYS.DELETE),
  requireResourcePolicy({ resource: 'tasks', action: 'delete' }),
  validate({ body: dto.bulkTaskDeleteDto }),
  controller.bulkDelete,
);
router.post(
  '/',
  requirePermission(TASK_PERMISSION_KEYS.CREATE),
  requireResourcePolicy({ resource: 'tasks', action: 'create' }),
  validate({ body: dto.createTaskDto }),
  controller.createTask,
);

router.get(
  '/:taskId',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.getTask,
);
router.patch(
  '/:taskId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.updateTaskDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.updateTask,
);
router.delete(
  '/:taskId',
  requirePermission(TASK_PERMISSION_KEYS.DELETE),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'delete',
    getTargetResource: loadTaskResource,
  }),
  controller.deleteTask,
);
router.post(
  '/:taskId/restore',
  requirePermission(TASK_PERMISSION_KEYS.DELETE),
  validate({ params: dto.taskIdParamDto, body: dto.restoreTaskDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'delete',
    getTargetResource: async (req) =>
      (await tenantTasksRepo.findById(req.tenant!.id, String(req.params.taskId), true)) as Record<
        string,
        unknown
      > | null,
  }),
  controller.restoreTask,
);
router.post(
  '/:taskId/duplicate',
  requirePermission(TASK_PERMISSION_KEYS.CREATE),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  requireResourcePolicy({ resource: 'tasks', action: 'create' }),
  controller.duplicateTask,
);

router.patch(
  '/:taskId/status',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.updateTaskStatusDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.updateStatus,
);
router.patch(
  '/:taskId/schedule',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.updateTaskScheduleDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.updateSchedule,
);

router.post(
  '/:taskId/assignees',
  requirePermission(TASK_PERMISSION_KEYS.ASSIGN),
  validate({ params: dto.taskIdParamDto, body: dto.assignTaskDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'assign',
    getTargetResource: loadTaskResource,
  }),
  controller.assignTask,
);
router.delete(
  '/:taskId/assignees/:memberId',
  requirePermission(TASK_PERMISSION_KEYS.ASSIGN),
  validate({ params: dto.taskAssigneeParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'assign',
    getTargetResource: loadTaskResource,
  }),
  controller.unassignTask,
);

router.get(
  '/:taskId/activity',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listActivity,
);
router.get(
  '/:taskId/comments',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listComments,
);
router.post(
  '/:taskId/comments',
  tenantLimiter,
  requirePermission(TASK_PERMISSION_KEYS.COMMENT),
  validate({ params: dto.taskIdParamDto, body: dto.createTaskCommentDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'comment',
    getTargetResource: loadTaskResource,
  }),
  controller.addComment,
);
router.patch(
  '/:taskId/comments/:commentId',
  tenantLimiter,
  requirePermission(TASK_PERMISSION_KEYS.COMMENT),
  validate({ params: dto.commentIdParamDto, body: dto.updateTaskCommentDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'comment',
    getTargetResource: loadTaskResource,
  }),
  controller.updateComment,
);
router.delete(
  '/:taskId/comments/:commentId',
  requirePermission(TASK_PERMISSION_KEYS.COMMENT),
  validate({ params: dto.commentIdParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'comment',
    getTargetResource: loadTaskResource,
  }),
  controller.deleteComment,
);

// v1.1 Task Labels, Watchers, Attachments, Checklist, Reminders
router.get(
  '/:taskId/labels',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listTaskLabels,
);
router.post(
  '/:taskId/labels/:labelId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskLabelParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.assignLabel,
);
router.delete(
  '/:taskId/labels/:labelId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskLabelParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.unassignLabel,
);

router.get(
  '/:taskId/watchers',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listWatchers,
);
router.post(
  '/:taskId/watchers',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.addTaskWatcherDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.addWatcher,
);
router.delete(
  '/:taskId/watchers/:memberId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskAssigneeParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.removeWatcher,
);

router.get(
  '/:taskId/attachments',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listAttachments,
);
router.post(
  '/:taskId/attachments',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.attachTaskFileDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.addAttachment,
);
router.delete(
  '/:taskId/attachments/:attachmentId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.attachmentIdParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.deleteAttachment,
);

router.get(
  '/:taskId/checklist',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listChecklist,
);
router.post(
  '/:taskId/checklist',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.createChecklistItemDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.addChecklistItem,
);
router.patch(
  '/:taskId/checklist/:itemId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.checklistItemParamDto, body: dto.updateChecklistItemDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.updateChecklistItem,
);
router.delete(
  '/:taskId/checklist/:itemId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.checklistItemParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.deleteChecklistItem,
);

router.get(
  '/:taskId/reminders',
  requirePermission(TASK_PERMISSION_KEYS.READ),
  validate({ params: dto.taskIdParamDto }),
  requireResourcePolicy({ resource: 'tasks', action: 'read', getTargetResource: loadTaskResource }),
  controller.listReminders,
);
router.post(
  '/:taskId/reminders',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.createTaskReminderDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.createReminder,
);
router.delete(
  '/:taskId/reminders/:reminderId',
  requirePermission(TASK_PERMISSION_KEYS.UPDATE),
  validate({ params: dto.reminderIdParamDto }),
  requireResourcePolicy({
    resource: 'tasks',
    action: 'update',
    getTargetResource: loadTaskResource,
  }),
  controller.cancelReminder,
);

export default router;
