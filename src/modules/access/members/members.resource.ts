import { tenantMembers } from '@/db/schema/tenancy/tenant-members';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const memberResource = definePolicyResource({
  table: tenantMembers,
  resource: 'members',
  displayName: 'Workspace Members',
  description: 'Scoped team member directory, export, and lifecycle administration',
  actions: ['read', 'create', 'update', 'delete', 'export', '*'],
  attributes: [
    'id',
    'tenantId',
    'primaryDepartmentId',
    'shiftId',
    'managerMemberId',
    'status',
    'employmentType',
    'location',
  ],
});
