import type { ResourceDefinition } from '@/modules/access/pbac/registry/pbac.registry';

// The overview has no single backing row. Source lists are scoped independently.
export const analyticsResource: ResourceDefinition = {
  resource: 'analytics',
  displayName: 'Workspace analytics',
  description: 'Workspace overview with independently scoped source records',
  actions: ['read', '*'],
  attributes: [
    {
      name: 'Tenant ID',
      path: 'resource.tenantId',
      type: 'string',
      description: 'Workspace identity',
    },
  ],
};
