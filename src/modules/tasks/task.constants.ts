/**
 * Shared Task Management constants (zero database or framework imports).
 * Stored in PostgreSQL as `text` with CHECK constraints for clean forward evolution.
 */

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_VISIBILITIES = ['PERSONAL', 'DEPARTMENT', 'WORKSPACE'] as const;
export type TaskVisibility = (typeof TASK_VISIBILITIES)[number];

export const PLATFORM_TASK_VISIBILITIES = ['PERSONAL', 'PLATFORM'] as const;
export type PlatformTaskVisibility = (typeof PLATFORM_TASK_VISIBILITIES)[number];

export const TASK_ASSIGNMENT_ROLES = ['PRIMARY', 'COLLABORATOR'] as const;
export type TaskAssignmentRole = (typeof TASK_ASSIGNMENT_ROLES)[number];

export const TASK_ACTIVITY_ACTOR_TYPES = ['USER', 'STAFF', 'SYSTEM'] as const;
export type TaskActivityActorType = (typeof TASK_ACTIVITY_ACTOR_TYPES)[number];

export const TASK_REMINDER_STATUSES = [
  'PENDING',
  'PROCESSING',
  'SENT',
  'FAILED',
  'CANCELLED',
] as const;
export type TaskReminderStatus = (typeof TASK_REMINDER_STATUSES)[number];

export const TASK_PERMISSION_KEYS = {
  READ: 'tasks:read',
  CREATE: 'tasks:create',
  UPDATE: 'tasks:update',
  DELETE: 'tasks:delete',
  ASSIGN: 'tasks:assign',
  COMMENT: 'tasks:comment',
  MANAGE: 'tasks:manage',
} as const;
export type TaskPermissionKey = (typeof TASK_PERMISSION_KEYS)[keyof typeof TASK_PERMISSION_KEYS];
