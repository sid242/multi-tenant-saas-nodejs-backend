import type { DomainModuleDefinition } from '@/modules/access/rbac/modules.types';

export const rbacModuleDefinition: DomainModuleDefinition = {
  key: 'rbac',
  name: 'Access Control & Roles',
  description: 'Manage custom roles, role permissions matrix, and member role assignments',
  icon: 'shield',
  sortOrder: 30,
  permissions: [
    {
      key: 'roles:read',
      name: 'View Roles & Permissions',
      action: 'read',
      description: 'Inspect available roles and permission sets',
    },
    {
      key: 'roles:create',
      name: 'Create Custom Role',
      action: 'create',
      description: 'Create custom roles',
    },
    {
      key: 'roles:update',
      name: 'Update Role Permissions',
      action: 'update',
      description: 'Modify permissions for custom roles',
    },
    {
      key: 'roles:delete',
      name: 'Delete Custom Role',
      action: 'delete',
      description: 'Delete non-system roles',
    },
    {
      key: 'roles:assign',
      name: 'Assign Member Roles',
      action: 'assign',
      description: 'Assign or reassign roles to members',
    },
    {
      key: 'modules:read',
      name: 'View Modules Catalog',
      action: 'read',
      description: 'Inspect system and custom modules',
    },
    {
      key: 'modules:manage',
      name: 'Manage System Modules',
      action: 'manage',
      description: 'Create, update, or remove application modules',
    },
    {
      key: 'permissions:manage',
      name: 'Manage Granular Permissions',
      action: 'manage',
      description: 'Create, update, or remove granular permissions',
    },
    {
      key: 'access:read',
      name: 'View Effective Access',
      action: 'read',
      description: 'Inspect user effective access, role inheritance, and permission provenance',
    },
    {
      key: 'access:simulate',
      name: 'Simulate Access Rules',
      action: 'simulate',
      description: 'Run zero-mutation access simulations for users and permissions',
    },
  ],
};
