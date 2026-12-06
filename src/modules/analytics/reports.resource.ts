import { reportDefinitions } from '@/db/schema/analytics/reports';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const reportResource = definePolicyResource({
  table: reportDefinitions,
  resource: 'reports',
  displayName: 'Reports and exports',
  description: 'Report definitions and their generated runs',
  actions: ['read', 'create', 'export', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'type', 'format'],
});
