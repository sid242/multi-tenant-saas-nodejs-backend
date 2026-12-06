import { addresses } from '@/db/schema/location/addresses';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const addressResource = definePolicyResource({
  table: addresses,
  resource: 'addresses',
  displayName: 'Workspace addresses',
  description: 'Private member and workspace address scopes',
  actions: ['read', 'create', 'update', 'delete', '*'],
  attributes: [
    'id',
    'tenantId',
    'memberId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'ownerType',
    'stateGeoId',
    'districtGeoId',
    'localityGeoId',
  ],
});
