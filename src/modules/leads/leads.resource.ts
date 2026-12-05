import { leads } from '@/db/schema/crm/leads';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const leadResource = definePolicyResource({
  table: leads,
  resource: 'leads',
  displayName: 'CRM Leads',
  description: 'Customer leads and sales prospect records',
  actions: ['read', 'create', 'update', 'delete', 'reassign', 'set_confidential', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentScopeId',
    'shiftId',
    'currency',
    'countryGeoId',
    'stateGeoId',
    'districtGeoId',
    'localityGeoId',
    'name',
    'assignedMemberId',
    'departmentId',
    'regionId',
    'isConfidential',
    'status',
    'createdAt',
  ],
});
