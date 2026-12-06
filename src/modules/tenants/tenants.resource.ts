import { tenants } from '@/db/schema/tenancy/tenants';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const tenantResource = definePolicyResource({
  table: tenants,
  resource: 'tenants',
  displayName: 'Tenants & Workspaces',
  description: 'Workspace accounts and settings',
  actions: ['read', 'update', 'delete', 'export', 'close', '*'],
  attributes: ['id', 'name', 'plan', 'status', 'region'],
});
