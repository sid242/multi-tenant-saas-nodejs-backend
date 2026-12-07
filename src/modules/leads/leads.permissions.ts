import type { DomainModuleDefinition } from '@/modules/access/rbac/modules.types';

export const leadsModuleDefinition: DomainModuleDefinition = {
  key: 'leads',
  name: 'CRM Leads',
  description: 'Manage prospective deals under workspace policies',
  icon: 'circle',
  permissions: [
    {
      key: 'leads:read',
      name: 'View leads',
      action: 'read',
      description: 'Read policy-scoped leads',
    },
    {
      key: 'leads:create',
      name: 'Create leads',
      action: 'create',
      description: 'Create leads under workspace policies',
    },
    {
      key: 'leads:update',
      name: 'Update leads',
      action: 'update',
      description: 'Update policy-scoped leads',
    },
    {
      key: 'leads:delete',
      name: 'Delete leads',
      action: 'delete',
      description: 'Delete policy-scoped leads',
    },
    {
      key: 'leads:reassign',
      name: 'Reassign leads',
      action: 'reassign',
      description: 'Change lead ownership and record assignments',
    },
    {
      key: 'leads:set_confidential',
      name: 'Change lead confidentiality',
      action: 'set_confidential',
      description: 'Change confidentiality of leads',
    },
  ],
};
