import { userGroups } from '@/db/schema/identity/user-groups';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const groupResource = definePolicyResource({
  table: userGroups,
  resource: 'groups',
  displayName: 'Workspace groups',
  description: 'Scoped group administration',
  actions: ['read', 'create', 'update', 'delete', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'status'],
});
