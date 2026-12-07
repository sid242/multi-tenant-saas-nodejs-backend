import type {
  PolicyActionName,
  PolicyResourceName,
} from '@/modules/access/pbac/registry/pbac.registry';

export const ASSIGNMENT_ENTITY_TYPES = [
  'Lead',
  'files',
  'file-folders',
  'groups',
  'addresses',
  'reports',
  'email-templates',
  'support-tickets',
  'chat',
  'api-keys',
  'webhooks',
  'whatsapp-accounts',
  'whatsapp-contacts',
  'whatsapp-templates',
  'whatsapp-campaigns',
  'whatsapp-conversations',
] as const;
export type AssignmentEntityType = (typeof ASSIGNMENT_ENTITY_TYPES)[number];

export interface AssignmentTarget {
  resource: PolicyResourceName;
  targetType?: string;
  readPermission: string;
  managePermission: string;
  manageAction: PolicyActionName;
}

export const ASSIGNMENT_TARGETS: Record<AssignmentEntityType, AssignmentTarget> = {
  Lead: {
    resource: 'leads',
    readPermission: 'leads:read',
    managePermission: 'leads:reassign',
    manageAction: 'reassign',
  },
  files: {
    resource: 'files',
    readPermission: 'files:read',
    managePermission: 'files:share',
    manageAction: 'share',
  },
  'file-folders': {
    resource: 'files',
    targetType: 'FileFolder',
    readPermission: 'files:read',
    managePermission: 'files:share',
    manageAction: 'share',
  },
  groups: {
    resource: 'groups',
    readPermission: 'groups:read',
    managePermission: 'groups:update',
    manageAction: 'update',
  },
  addresses: {
    resource: 'addresses',
    readPermission: 'addresses:read',
    managePermission: 'addresses:write',
    manageAction: 'update',
  },
  reports: {
    resource: 'reports',
    readPermission: 'reports:read',
    managePermission: 'reports:run',
    manageAction: 'export',
  },
  'email-templates': {
    resource: 'email-templates',
    readPermission: 'email-templates:read',
    managePermission: 'email-templates:write',
    manageAction: 'update',
  },
  'support-tickets': {
    resource: 'support-tickets',
    readPermission: 'support:read',
    managePermission: 'support:create',
    manageAction: 'update',
  },
  chat: {
    resource: 'chat',
    readPermission: 'chat:read',
    managePermission: 'chat:manage',
    manageAction: 'update',
  },
  'api-keys': {
    resource: 'api-keys',
    readPermission: 'api_keys:read',
    managePermission: 'api_keys:manage',
    manageAction: 'update',
  },
  webhooks: {
    resource: 'webhooks',
    readPermission: 'webhooks:read',
    managePermission: 'webhooks:manage',
    manageAction: 'update',
  },
  'whatsapp-accounts': {
    resource: 'whatsapp-accounts',
    readPermission: 'whatsapp:account:read',
    managePermission: 'whatsapp:account:manage',
    manageAction: 'update',
  },
  'whatsapp-contacts': {
    resource: 'whatsapp-contacts',
    readPermission: 'whatsapp:contact:read',
    managePermission: 'whatsapp:contact:manage',
    manageAction: 'update-consent',
  },
  'whatsapp-templates': {
    resource: 'whatsapp-templates',
    readPermission: 'whatsapp:template:read',
    managePermission: 'whatsapp:template:write',
    manageAction: 'update',
  },
  'whatsapp-campaigns': {
    resource: 'whatsapp-campaigns',
    readPermission: 'whatsapp:campaign:read',
    managePermission: 'whatsapp:campaign:manage',
    manageAction: 'manage',
  },
  'whatsapp-conversations': {
    resource: 'whatsapp-conversations',
    readPermission: 'whatsapp:conversation:read',
    managePermission: 'whatsapp:conversation:assign',
    manageAction: 'assign',
  },
};
