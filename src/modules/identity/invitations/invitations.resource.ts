import { tenantInvitations } from '@/db/schema/tenancy/tenant-invitations';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const invitationResource = definePolicyResource({
  table: tenantInvitations,
  resource: 'invitations',
  displayName: 'Workspace Invitations',
  description: 'Scoped pending and historical member invitations',
  actions: ['read', 'create', 'update', 'delete', '*'],
  attributes: [
    'id',
    'tenantId',
    'invitedByMemberId',
    'departmentId',
    'shiftId',
    'status',
    'roleId',
  ],
});
