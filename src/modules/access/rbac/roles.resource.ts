import { roles } from '@/db/schema/access/rbac';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const roleResource = definePolicyResource({
  table: roles,
  resource: 'roles',
  displayName: 'Roles & Permissions',
  description: 'Workspace role assignments and security policies',
  actions: ['read', 'create', 'update', 'delete', '*'],
  attributes: ['id', 'name'],
});
