import type { DomainModuleDefinition } from '@/modules/access/rbac/modules.types';

export const orgModuleDefinition: DomainModuleDefinition = {
  key: 'org',
  name: 'Organization & Hierarchy',
  description: 'Manage departments, shifts, reporting hierarchy, and member data scopes',
  icon: 'building',
  sortOrder: 29,
  permissions: [
    {
      key: 'departments:read',
      name: 'View Departments',
      action: 'read',
      description: 'View tenant departments and organizational units',
    },
    {
      key: 'departments:create',
      name: 'Create Department',
      action: 'create',
      description: 'Create new departments within the workspace',
    },
    {
      key: 'departments:update',
      name: 'Update Department',
      action: 'update',
      description: 'Modify department names, codes, and parent departments',
    },
    {
      key: 'departments:delete',
      name: 'Delete Department',
      action: 'delete',
      description: 'Archive departments from the workspace',
    },
    {
      key: 'shifts:read',
      name: 'View Shifts',
      action: 'read',
      description: 'View workspace work shifts and schedules',
    },
    {
      key: 'shifts:create',
      name: 'Create Shift',
      action: 'create',
      description: 'Create new work shifts within the workspace',
    },
    {
      key: 'shifts:update',
      name: 'Update Shift',
      action: 'update',
      description: 'Modify work shift timings and timezones',
    },
    {
      key: 'shifts:delete',
      name: 'Delete Shift',
      action: 'delete',
      description: 'Delete work shifts from the workspace',
    },
    {
      key: 'member-scopes:read',
      name: 'View Member Data Scopes',
      action: 'read',
      description: 'View department, shift, and geographic data scopes for workspace members',
    },
    {
      key: 'member-scopes:update',
      name: 'Manage Member Data Scopes',
      action: 'update',
      description: 'Assign department, shift, and geographic data scopes to workspace members',
      riskLevel: 'HIGH',
    },
    {
      key: 'hierarchy:read',
      name: 'View Reporting Hierarchy',
      action: 'read',
      description: 'View reporting lines, org tree, and entity assignments',
    },
    {
      key: 'hierarchy:update',
      name: 'Manage Reporting Hierarchy',
      action: 'update',
      description:
        'Update manager relationships, entity assignments, and rebuild hierarchy closure',
      riskLevel: 'HIGH',
    },
  ],
};
