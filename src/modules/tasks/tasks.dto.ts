import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';

import {
  PLATFORM_TASK_VISIBILITIES,
  TASK_ASSIGNMENT_ROLES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_VISIBILITIES,
} from './task.constants';

const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date string');

const safeHtml = (value: string) =>
  sanitizeHtml(value, {
    allowedTags: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'ul',
      'ol',
      'li',
      'blockquote',
      'code',
      'pre',
      'a',
      'h1',
      'h2',
      'h3',
      'h4',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
  }).trim();

export const taskStatusSchema = z.enum(TASK_STATUSES);
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export const taskVisibilitySchema = z.enum(TASK_VISIBILITIES);
export const platformTaskVisibilitySchema = z.enum(PLATFORM_TASK_VISIBILITIES);
export const taskAssignmentRoleSchema = z.enum(TASK_ASSIGNMENT_ROLES);

export const taskIdParamDto = z.object({
  taskId: z.string().uuid(),
});

export const taskAssigneeParamDto = z.object({
  taskId: z.string().uuid(),
  memberId: z.string().uuid(),
});

export const commentIdParamDto = z.object({
  taskId: z.string().uuid(),
  commentId: z.string().uuid(),
});

export const createTaskDto = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(200),
    description: z.string().max(20_000).transform(safeHtml).nullable().optional(),
    status: taskStatusSchema.default('TODO'),
    priority: taskPrioritySchema.default('MEDIUM'),
    visibility: taskVisibilitySchema.default('WORKSPACE'),
    departmentId: z.string().uuid().nullable().optional(),
    isAllDay: z.boolean().default(true),
    startDate: dateStringSchema.nullable().optional(),
    dueDate: dateStringSchema.nullable().optional(),
    startsAt: z.coerce.date().nullable().optional(),
    endsAt: z.coerce.date().nullable().optional(),
    timezone: z.string().trim().max(100).nullable().optional(),
    estimatedMinutes: z.coerce.number().int().min(0).max(100_000).nullable().optional(),
    parentTaskId: z.string().uuid().nullable().optional(),
    primaryAssigneeMemberId: z.string().uuid().nullable().optional(),
    collaboratorMemberIds: z.array(z.string().uuid()).max(20).optional(),
  })
  .strict();

export type CreateTaskDto = z.infer<typeof createTaskDto>;

export const createPlatformTaskDto = createTaskDto
  .extend({
    visibility: platformTaskVisibilitySchema.default('PLATFORM'),
  })
  .strict();

export const updateTaskDto = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(20_000).transform(safeHtml).nullable().optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    visibility: taskVisibilitySchema.optional(),
    departmentId: z.string().uuid().nullable().optional(),
    isAllDay: z.boolean().optional(),
    startDate: dateStringSchema.nullable().optional(),
    dueDate: dateStringSchema.nullable().optional(),
    startsAt: z.coerce.date().nullable().optional(),
    endsAt: z.coerce.date().nullable().optional(),
    timezone: z.string().trim().max(100).nullable().optional(),
    estimatedMinutes: z.coerce.number().int().min(0).max(100_000).nullable().optional(),
    parentTaskId: z.string().uuid().nullable().optional(),
    version: z.coerce.number().int().min(1),
  })
  .strict();

export type UpdateTaskDto = z.infer<typeof updateTaskDto>;

export const updateTaskStatusDto = z
  .object({
    status: taskStatusSchema,
    version: z.coerce.number().int().min(1),
  })
  .strict();

export type UpdateTaskStatusDto = z.infer<typeof updateTaskStatusDto>;

export const updateTaskScheduleDto = z
  .object({
    isAllDay: z.boolean().optional(),
    startDate: dateStringSchema.nullable().optional(),
    dueDate: dateStringSchema.nullable().optional(),
    startsAt: z.coerce.date().nullable().optional(),
    endsAt: z.coerce.date().nullable().optional(),
    timezone: z.string().trim().max(100).nullable().optional(),
    version: z.coerce.number().int().min(1),
  })
  .strict();

export type UpdateTaskScheduleDto = z.infer<typeof updateTaskScheduleDto>;

export const restoreTaskDto = z
  .object({
    version: z.coerce.number().int().min(1),
  })
  .strict();

export type RestoreTaskDto = z.infer<typeof restoreTaskDto>;

export const assignTaskDto = z
  .object({
    memberId: z.string().uuid(),
    role: taskAssignmentRoleSchema.default('PRIMARY'),
  })
  .strict();

export type AssignTaskDto = z.infer<typeof assignTaskDto>;

export const createTaskCommentDto = z
  .object({
    body: z.string().trim().min(1, 'Comment cannot be empty').max(10_000).transform(safeHtml),
  })
  .strict();

export type CreateTaskCommentDto = z.infer<typeof createTaskCommentDto>;

export const updateTaskCommentDto = z
  .object({
    body: z.string().trim().min(1, 'Comment cannot be empty').max(10_000).transform(safeHtml),
  })
  .strict();

export type UpdateTaskCommentDto = z.infer<typeof updateTaskCommentDto>;

export const bulkTaskStatusDto = z
  .object({
    items: z
      .array(
        z
          .object({
            taskId: z.string().uuid(),
            version: z.coerce.number().int().min(1),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    status: taskStatusSchema,
  })
  .strict();

export type BulkTaskStatusDto = z.infer<typeof bulkTaskStatusDto>;

export const bulkTaskAssignDto = z
  .object({
    taskIds: z.array(z.string().uuid()).min(1).max(100),
    memberId: z.string().uuid(),
    role: taskAssignmentRoleSchema.default('PRIMARY'),
  })
  .strict();

export type BulkTaskAssignDto = z.infer<typeof bulkTaskAssignDto>;

export const bulkTaskDeleteDto = z
  .object({
    taskIds: z.array(z.string().uuid()).min(1).max(100),
  })
  .strict();

export type BulkTaskDeleteDto = z.infer<typeof bulkTaskDeleteDto>;

export const listTasksQueryDto = z.object({
  search: z.string().trim().max(200).optional(),
  status: z.string().trim().optional(),
  priority: z.string().trim().optional(),
  visibility: taskVisibilitySchema.optional(),
  departmentId: z.string().uuid().optional(),
  assigneeId: z.string().uuid().optional(),
  createdBy: z.string().uuid().optional(),
  dueFrom: dateStringSchema.optional(),
  dueTo: dateStringSchema.optional(),
  overdue: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sortBy: z
    .enum(['createdAt', 'updatedAt', 'dueDate', 'priority', 'status', 'title'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type ListTasksQueryDto = z.infer<typeof listTasksQueryDto>;

export const updatePlatformTaskDto = updateTaskDto
  .extend({
    visibility: platformTaskVisibilitySchema.optional(),
  })
  .strict();

export const listPlatformTasksQueryDto = listTasksQueryDto.extend({
  visibility: platformTaskVisibilitySchema.optional(),
});

const MAX_CALENDAR_RANGE_MS = 100 * 24 * 60 * 60 * 1000;

export const calendarTasksQueryDto = z
  .object({
    start: z.coerce.date(),
    end: z.coerce.date(),
    status: z.string().trim().optional(),
    priority: z.string().trim().optional(),
    departmentId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().optional(),
  })
  .refine((v) => v.end.getTime() >= v.start.getTime(), {
    message: 'Calendar end date must be after start date',
    path: ['end'],
  })
  .refine((v) => v.end.getTime() - v.start.getTime() <= MAX_CALENDAR_RANGE_MS, {
    message: 'Calendar date range cannot exceed 100 days',
    path: ['end'],
  });

export type CalendarTasksQueryDto = z.infer<typeof calendarTasksQueryDto>;

// ==========================================
// v1.1 DTOs: Labels, Watchers, Attachments, Checklists, Reminders
// ==========================================

export const createTaskLabelDto = z
  .object({
    name: z.string().trim().min(1).max(60),
    color: z.string().trim().max(20).nullable().optional(),
  })
  .strict();

export type CreateTaskLabelDto = z.infer<typeof createTaskLabelDto>;

export const labelIdParamDto = z.object({ labelId: z.string().uuid() });
export const taskLabelParamDto = z.object({
  taskId: z.string().uuid(),
  labelId: z.string().uuid(),
});

export const addTaskWatcherDto = z.object({ memberId: z.string().uuid() }).strict();
export type AddTaskWatcherDto = z.infer<typeof addTaskWatcherDto>;

export const attachTaskFileDto = z
  .object({
    fileId: z.string().uuid().nullable().optional(),
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(150),
    fileSize: z.coerce.number().int().min(0).max(500_000_000),
  })
  .strict();

export type AttachTaskFileDto = z.infer<typeof attachTaskFileDto>;
export const attachmentIdParamDto = z.object({
  taskId: z.string().uuid(),
  attachmentId: z.string().uuid(),
});

export const createChecklistItemDto = z
  .object({
    title: z.string().trim().min(1).max(200),
    position: z.coerce.number().int().min(0).max(10_000).optional(),
  })
  .strict();

export type CreateChecklistItemDto = z.infer<typeof createChecklistItemDto>;

export const updateChecklistItemDto = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    isCompleted: z.boolean().optional(),
    position: z.coerce.number().int().min(0).max(10_000).optional(),
  })
  .strict();

export type UpdateChecklistItemDto = z.infer<typeof updateChecklistItemDto>;
export const checklistItemParamDto = z.object({
  taskId: z.string().uuid(),
  itemId: z.string().uuid(),
});

export const createTaskReminderDto = z
  .object({
    remindAt: z.coerce.date(),
    channel: z.enum(['IN_APP', 'EMAIL']).default('IN_APP'),
    recipientMemberId: z.string().uuid().optional(),
  })
  .strict();

export type CreateTaskReminderDto = z.infer<typeof createTaskReminderDto>;
export const reminderIdParamDto = z.object({
  taskId: z.string().uuid(),
  reminderId: z.string().uuid(),
});
