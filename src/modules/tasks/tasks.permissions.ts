import type { DomainModuleDefinition } from '@/modules/access/rbac/modules.types';

import { TASK_PERMISSION_KEYS } from './task.constants';

export const tasksModuleDefinition: DomainModuleDefinition = {
  key: 'tasks',
  name: 'Tasks & Calendar',
  description: 'Manage team and personal tasks, assignments, comments, and calendar schedules',
  icon: 'list-checks',
  permissions: [
    {
      key: TASK_PERMISSION_KEYS.READ,
      name: 'View tasks',
      action: 'read',
      description: 'View tasks the visibility rules allow',
    },
    {
      key: TASK_PERMISSION_KEYS.CREATE,
      name: 'Create tasks',
      action: 'create',
      description: 'Create new tasks in the workspace',
    },
    {
      key: TASK_PERMISSION_KEYS.UPDATE,
      name: 'Update tasks',
      action: 'update',
      description: 'Edit task details, status, and schedule',
    },
    {
      key: TASK_PERMISSION_KEYS.DELETE,
      name: 'Delete and restore tasks',
      action: 'delete',
      description: 'Soft-delete and restore tasks',
    },
    {
      key: TASK_PERMISSION_KEYS.ASSIGN,
      name: 'Assign tasks',
      action: 'assign',
      description: 'Add or remove active workspace members on tasks',
    },
    {
      key: TASK_PERMISSION_KEYS.COMMENT,
      name: 'Comment on tasks',
      action: 'comment',
      description: 'Comment on visible tasks',
    },
    {
      key: TASK_PERMISSION_KEYS.MANAGE,
      name: 'Manage all tasks in scope',
      action: 'manage',
      description: 'Act on all tasks inside the member data scope',
    },
  ],
};
