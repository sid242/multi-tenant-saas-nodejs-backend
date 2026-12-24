import { Router } from 'express';

import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';
import * as dto from '@/modules/tasks/tasks.dto';

import * as controller from './platform-tasks.controller';

const router: Router = Router();

router.use(requirePlatformAuth);

router.get(
  '/',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_READ),
  validate({ query: dto.listPlatformTasksQueryDto }),
  controller.listTasks,
);
router.get(
  '/summary',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_READ),
  controller.getSummary,
);
router.get(
  '/calendar',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_READ),
  validate({ query: dto.calendarTasksQueryDto }),
  controller.getCalendar,
);
router.post(
  '/bulk/status',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_UPDATE),
  validate({ body: dto.bulkTaskStatusDto }),
  controller.bulkUpdateStatus,
);
router.post(
  '/bulk/assign',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_ASSIGN),
  validate({ body: dto.bulkTaskAssignDto }),
  controller.bulkAssign,
);
router.post(
  '/bulk/delete',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_DELETE),
  validate({ body: dto.bulkTaskDeleteDto }),
  controller.bulkDelete,
);
router.post(
  '/',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_CREATE),
  validate({ body: dto.createPlatformTaskDto }),
  controller.createTask,
);

router.get(
  '/:taskId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_READ),
  validate({ params: dto.taskIdParamDto }),
  controller.getTask,
);
router.patch(
  '/:taskId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.updatePlatformTaskDto }),
  controller.updateTask,
);
router.delete(
  '/:taskId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_DELETE),
  validate({ params: dto.taskIdParamDto }),
  controller.deleteTask,
);
router.post(
  '/:taskId/restore',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_DELETE),
  validate({ params: dto.taskIdParamDto, body: dto.restoreTaskDto }),
  controller.restoreTask,
);
router.post(
  '/:taskId/duplicate',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_CREATE),
  validate({ params: dto.taskIdParamDto }),
  controller.duplicateTask,
);

router.patch(
  '/:taskId/status',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.updateTaskStatusDto }),
  controller.updateStatus,
);
router.patch(
  '/:taskId/schedule',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_UPDATE),
  validate({ params: dto.taskIdParamDto, body: dto.updateTaskScheduleDto }),
  controller.updateSchedule,
);

router.post(
  '/:taskId/assignees',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_ASSIGN),
  validate({ params: dto.taskIdParamDto, body: dto.assignTaskDto }),
  controller.assignTask,
);
router.delete(
  '/:taskId/assignees/:memberId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_ASSIGN),
  validate({ params: dto.taskAssigneeParamDto }),
  controller.unassignTask,
);

router.get(
  '/:taskId/activity',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_READ),
  validate({ params: dto.taskIdParamDto }),
  controller.listActivity,
);
router.get(
  '/:taskId/comments',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_READ),
  validate({ params: dto.taskIdParamDto }),
  controller.listComments,
);
router.post(
  '/:taskId/comments',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_COMMENT),
  validate({ params: dto.taskIdParamDto, body: dto.createTaskCommentDto }),
  controller.addComment,
);
router.patch(
  '/:taskId/comments/:commentId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_COMMENT),
  validate({ params: dto.commentIdParamDto, body: dto.updateTaskCommentDto }),
  controller.updateComment,
);
router.delete(
  '/:taskId/comments/:commentId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.TASKS_COMMENT),
  validate({ params: dto.commentIdParamDto }),
  controller.deleteComment,
);

export default router;
