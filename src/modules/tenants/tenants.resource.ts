import { tenants } from '@/db/schema/tenancy/tenants';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

const tenantTableResource = definePolicyResource({
  table: tenants,
  resource: 'tenants',
  displayName: 'Tenants & Workspaces',
  description: 'Workspace accounts and settings',
  actions: ['read', 'update', 'export', 'close', '*'],
  attributes: ['id', 'name', 'plan', 'status', 'region'],
});

// Tenant guards expose workspace identity using the same tenantId alias as other resources.
export const tenantResource = {
  ...tenantTableResource,
  attributes: [
    ...tenantTableResource.attributes,
    {
      name: 'tenantId',
      path: 'resource.tenantId',
      type: 'string' as const,
      description: 'Workspace identity (alias of id)',
    },
  ],
};
