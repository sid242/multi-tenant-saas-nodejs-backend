import { tenantTasks } from '@/db/schema/tasks/tenant-tasks';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const taskResource = definePolicyResource({
  table: tenantTasks,
  resource: 'tasks',
  displayName: 'Tasks & Calendar',
  description: 'Workspace tasks, schedules, and assignments',
  // tasks:manage is an RBAC relation override; PBAC enforces the concrete operation below.
  actions: ['read', 'create', 'update', 'delete', 'assign', 'comment', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'status',
    'priority',
    'visibility',
    'departmentId',
    'createdAt',
  ],
});
