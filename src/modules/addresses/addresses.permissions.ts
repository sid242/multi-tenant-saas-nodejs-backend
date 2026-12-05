import type { DomainModuleDefinition } from '@/modules/access/rbac/modules.types';

export const addressesModuleDefinition: DomainModuleDefinition = {
  key: 'addresses',
  name: 'Addresses & Locations',
  description: 'Workspace and member addresses with India administrative-location validation',
  icon: 'map-pin',
  sortOrder: 60,
  permissions: [
    {
      key: 'member-addresses:read',
      name: 'View Member Private Addresses',
      action: 'read',
      resource: 'member-addresses',
      description: 'Read private member location and contact details',
      riskLevel: 'HIGH',
    },
    {
      key: 'member-addresses:update',
      name: 'Manage Member Private Addresses',
      action: 'update',
      resource: 'member-addresses',
      description: 'Create, edit and remove private member addresses',
      riskLevel: 'HIGH',
    },
    {
      key: 'addresses:read',
      name: 'View Addresses',
      action: 'read',
      description: 'View workspace addresses',
    },
    {
      key: 'addresses:write',
      name: 'Manage Addresses',
      action: 'create',
      description: 'Create and edit workspace addresses',
    },
    {
      key: 'addresses:delete',
      name: 'Delete Addresses',
      action: 'delete',
      description: 'Delete workspace addresses',
    },
  ],
};
