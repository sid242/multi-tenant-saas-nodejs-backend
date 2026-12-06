import { departments } from '@/db/schema/org/structures';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

// Department columns back the shared fields; code is retained for existing department policies.
export const orgResource = definePolicyResource({
  table: departments,
  resource: 'org',
  displayName: 'Organization Structure',
  description: 'Departments, shifts, reporting hierarchy, and member scopes',
  actions: ['read', 'create', 'update', 'delete', '*'],
  // code applies to departments only; keep it for existing policy compatibility.
  attributes: ['id', 'tenantId', 'name', 'code'],
});
