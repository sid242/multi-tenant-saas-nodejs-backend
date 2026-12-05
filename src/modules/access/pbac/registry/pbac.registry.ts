/**
 * PBAC Attribute & Resource Registry
 * Defines all available resources, actions, and attributes with their types.
 * Used for DTO validation, compiler verification, and the policy builder UI.
 */

export type AttributeDataType = 'string' | 'number' | 'boolean' | 'date' | 'array';

export interface AttributeDefinition {
  name: string;
  path: string;
  type: AttributeDataType;
  description: string;
}

export interface ResourceDefinition {
  resource: string;
  displayName: string;
  description: string;
  actions: string[];
  attributes: AttributeDefinition[];
}

export const COMMON_ACTOR_ATTRIBUTES: AttributeDefinition[] = [
  {
    name: 'Tenant ID',
    path: 'actor.tenantId',
    type: 'string',
    description: 'Tenant ID of the current workspace',
  },
  {
    name: 'User ID',
    path: 'actor.userId',
    type: 'string',
    description: 'ID of the authenticated user performing the action',
  },
  {
    name: 'Member ID',
    path: 'actor.memberId',
    type: 'string',
    description: 'Tenant membership ID of the authenticated user',
  },
  {
    name: 'Primary Department ID',
    path: 'actor.primaryDepartmentId',
    type: 'string',
    description: 'Primary department UUID assigned to the member',
  },
  {
    name: 'Department IDs',
    path: 'actor.departmentIds',
    type: 'array',
    description: 'All department UUIDs scoped to the member',
  },
  {
    name: 'Shift ID',
    path: 'actor.shiftId',
    type: 'string',
    description: 'Primary shift UUID assigned to the member',
  },
  {
    name: 'Shift IDs',
    path: 'actor.shiftIds',
    type: 'array',
    description: 'All shift UUIDs scoped to the member',
  },
  {
    name: 'Geo IDs',
    path: 'actor.geoIds',
    type: 'array',
    description: 'Expanded geographic entity IDs scoped to the member',
  },
  {
    name: 'Geo State IDs',
    path: 'actor.geoStateIds',
    type: 'array',
    description: 'Expanded state-level geo entity IDs scoped to the member',
  },
  {
    name: 'Geo District IDs',
    path: 'actor.geoDistrictIds',
    type: 'array',
    description: 'Expanded district-level geo entity IDs scoped to the member',
  },
  {
    name: 'Geo Locality IDs',
    path: 'actor.geoLocalityIds',
    type: 'array',
    description: 'Expanded city/subdistrict/area geo entity IDs scoped to the member',
  },
  {
    name: 'Team Member IDs',
    path: 'actor.teamMemberIds',
    type: 'array',
    description: 'Member IDs in the actor reporting subtree',
  },
  {
    name: 'Department ID',
    path: 'actor.departmentId',
    type: 'string',
    description: 'Department to which the member belongs',
  },
  {
    name: 'Region ID',
    path: 'actor.regionId',
    type: 'string',
    description: 'Geographic or sales region assigned to the member',
  },
  {
    name: 'Role Keys',
    path: 'actor.roleKeys',
    type: 'array',
    description: 'List of role keys assigned to the member',
  },
  {
    name: 'Group IDs',
    path: 'actor.groupIds',
    type: 'array',
    description: 'Active user group IDs the member belongs to',
  },
  {
    name: 'Group Slugs',
    path: 'actor.groupSlugs',
    type: 'array',
    description: 'Active user group slugs the member belongs to',
  },
];

export const COMMON_ENV_ATTRIBUTES: AttributeDefinition[] = [
  {
    name: 'Current Time',
    path: 'env.currentTime',
    type: 'date',
    description: 'Evaluation timestamp',
  },
  {
    name: 'IP Address',
    path: 'env.ip',
    type: 'string',
    description: 'Client IP address of the incoming request',
  },
];

export const PBAC_REGISTRY: {
  resources: ResourceDefinition[];
  commonActorAttributes: AttributeDefinition[];
  commonEnvAttributes: AttributeDefinition[];
  operators: {
    operator: string;
    description: string;
    supportedTypes: AttributeDataType[];
  }[];
} = {
  resources: [
    {
      resource: 'whatsapp-contacts',
      displayName: 'WhatsApp contacts and consent',
      description: 'Contact scope also governs consent records and delivery source access',
      actions: ['read', 'create', 'update-consent', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'phoneNumber',
        'displayName',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Contact ${key}`,
      })),
    },
    {
      resource: 'whatsapp-accounts',
      displayName: 'WhatsApp accounts and numbers',
      description: 'Scoped business account connections and their phone numbers',
      actions: ['read', 'create', 'update', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'wabaId',
        'connectionStatus',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Account ${key}`,
      })),
    },
    {
      resource: 'whatsapp-usage',
      displayName: 'WhatsApp usage',
      description:
        'Usage records and currency/category aggregates with inherited message visibility',
      actions: ['read', '*'],
      attributes: [
        'id',
        'tenantId',
        'wabaId',
        'phoneNumberId',
        'recipientCountry',
        'templateCategory',
        'currency',
        'deliveryStatus',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `WhatsApp usage ${key}`,
      })),
    },
    {
      resource: 'whatsapp-conversations',
      displayName: 'WhatsApp conversations',
      description: 'Inbox conversations and inherited message history',
      actions: ['read', 'reply', 'assign', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'assignedMemberId',
        'departmentId',
        'shiftId',
        'status',
        'contactId',
        'phoneNumberId',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Conversation ${key}`,
      })),
    },
    {
      resource: 'activity',
      displayName: 'Activity feed',
      description: 'Immutable workspace activity scoped by actor and organization',
      actions: ['read', '*'],
      attributes: [
        'id',
        'tenantId',
        'actorMemberId',
        'departmentId',
        'shiftId',
        'entityType',
        'verb',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Activity ${key}`,
      })),
    },
    {
      resource: 'usage',
      displayName: 'Metered usage',
      description: 'Workspace meter aggregates; scope by meter rather than individual actor',
      actions: ['read', 'create', '*'],
      attributes: ['tenantId', 'meter', 'unit'].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Usage ${key}`,
      })),
    },
    {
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
    },
    {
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
        'stateGeoId',
        'districtGeoId',
        'localityGeoId',
        'ownerType',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Address ${key}`,
      })),
    },
    {
      resource: 'whatsapp-templates',
      displayName: 'WhatsApp templates',
      description: 'Scoped WhatsApp template administration',
      actions: ['read', 'create', 'update', 'delete', 'submit', 'sync', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'status',
        'category',
        'language',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `WhatsApp template ${key}`,
      })),
    },
    {
      resource: 'whatsapp-campaigns',
      displayName: 'WhatsApp campaigns',
      description: 'Scoped campaign drafts and execution',
      actions: ['read', 'create', 'manage', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'status',
        'templateId',
        'phoneNumberId',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `WhatsApp campaign ${key}`,
      })),
    },
    {
      displayName: 'Email templates',
      description: 'Workspace template content and inherited version history',
      resource: 'email-templates',
      actions: ['read', 'create', 'update', 'delete', 'send', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'category',
        'status',
        'locale',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Email template ${key}`,
      })),
    },
    {
      resource: 'reports',
      displayName: 'Reports and exports',
      description: 'Report definitions and their generated runs',
      actions: ['read', 'create', 'export', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'type',
        'format',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Report ${key}`,
      })),
    },
    {
      resource: 'groups',
      displayName: 'Workspace groups',
      description: 'Scoped group administration',
      actions: ['read', 'create', 'update', 'delete', '*'],
      attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'status'].map(
        (key) => ({
          name: key,
          path: `resource.${key}`,
          type: 'string' as const,
          description: `Group ${key}`,
        }),
      ),
    },
    {
      resource: 'files',
      displayName: 'Files and folders',
      description: 'Workspace file ownership, folder and organization scopes',
      actions: ['read', 'create', 'update', 'delete', 'share', '*'],
      attributes: [
        'id',
        'tenantId',
        'ownerMemberId',
        'createdByMemberId',
        'folderId',
        'departmentId',
        'shiftId',
        'visibility',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `File ${key}`,
      })),
    },
    {
      resource: 'leads',
      displayName: 'CRM Leads',
      description: 'Customer leads and sales prospect records',
      actions: ['read', 'create', 'update', 'delete', 'reassign', 'set_confidential', '*'],
      attributes: [
        {
          name: 'Lead ID',
          path: 'resource.id',
          type: 'string',
          description: 'Unique identifier of the lead',
        },
        {
          name: 'Tenant ID',
          path: 'resource.tenantId',
          type: 'string',
          description: 'Owning tenant UUID of the lead',
        },
        {
          name: 'Created By Member ID',
          path: 'resource.createdByMemberId',
          type: 'string',
          description: 'Member who created the lead',
        },
        ...[
          'departmentScopeId',
          'shiftId',
          'countryGeoId',
          'stateGeoId',
          'districtGeoId',
          'localityGeoId',
          'currency',
        ].map((key) => ({
          name: key,
          path: `resource.${key}`,
          type: 'string' as const,
          description: `Lead ${key}`,
        })),
        {
          name: 'Name',
          path: 'resource.name',
          type: 'string',
          description: 'Lead or organization name',
        },
        {
          name: 'Assigned Member ID',
          path: 'resource.assignedMemberId',
          type: 'string',
          description: 'Member assigned to handle the lead',
        },
        {
          name: 'Department ID',
          path: 'resource.departmentId',
          type: 'string',
          description: 'Department owning the lead record',
        },
        {
          name: 'Region ID',
          path: 'resource.regionId',
          type: 'string',
          description: 'Geographic region of the lead',
        },
        {
          name: 'Is Confidential',
          path: 'resource.isConfidential',
          type: 'boolean',
          description: 'Whether the lead contains sensitive or confidential data',
        },
        {
          name: 'Status',
          path: 'resource.status',
          type: 'string',
          description: 'Current lifecycle status of the lead',
        },
        {
          name: 'Created At',
          path: 'resource.createdAt',
          type: 'date',
          description: 'Creation timestamp',
        },
      ],
    },
    {
      resource: 'tenants',
      displayName: 'Tenants & Workspaces',
      description: 'Workspace accounts and settings',
      actions: ['read', 'update', 'delete', 'export', 'close', '*'],
      attributes: [
        {
          name: 'Tenant ID',
          path: 'resource.id',
          type: 'string',
          description: 'Workspace ID',
        },
        {
          name: 'Workspace Name',
          path: 'resource.name',
          type: 'string',
          description: 'Display name of the workspace',
        },
        {
          name: 'Plan',
          path: 'resource.plan',
          type: 'string',
          description: 'Subscription plan key',
        },
      ],
    },
    {
      resource: 'billing',
      displayName: 'Billing & Subscriptions',
      description: 'Payment orders, invoices, and subscriptions',
      actions: ['read', 'manage', 'checkout', 'refund', '*'],
      attributes: [
        {
          name: 'Tenant ID',
          path: 'resource.tenantId',
          type: 'string',
          description: 'Workspace owning the billing record',
        },
        {
          name: 'Amount (Minor)',
          path: 'resource.amountMinor',
          type: 'number',
          description: 'Payment amount in smallest currency unit',
        },
        {
          name: 'Currency',
          path: 'resource.currency',
          type: 'string',
          description: 'Three-letter ISO currency code',
        },
        {
          name: 'Status',
          path: 'resource.status',
          type: 'string',
          description: 'Payment or subscription status',
        },
      ],
    },
    {
      resource: 'roles',
      displayName: 'Roles & Permissions',
      description: 'Workspace role assignments and security policies',
      actions: ['read', 'create', 'update', 'delete', 'assign', '*'],
      attributes: [
        {
          name: 'Role ID',
          path: 'resource.id',
          type: 'string',
          description: 'Unique role identifier',
        },
        {
          name: 'Role Name',
          path: 'resource.name',
          type: 'string',
          description: 'Role name',
        },
      ],
    },
    {
      resource: 'email-delivery-logs',
      displayName: 'Email Delivery Logs',
      description:
        'Outbound email message logs (template sends inherit parent template read scope)',
      actions: ['read', '*'],
      attributes: [
        'id',
        'tenantId',
        'templateId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'status',
        'provider',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Email delivery log ${key}`,
      })),
    },
    {
      resource: 'email-suppressions',
      displayName: 'Email Suppressions',
      description: 'Scoped email suppression entries',
      actions: ['read', 'create', 'delete', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'reason',
        'email',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Email suppression ${key}`,
      })),
    },
    {
      resource: 'api-keys',
      displayName: 'Developer API Keys',
      description: 'Scoped workspace API keys',
      actions: ['read', 'create', 'update', 'delete', '*'],
      attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'prefix'].map(
        (key) => ({
          name: key,
          path: `resource.${key}`,
          type: 'string' as const,
          description: `API key ${key}`,
        }),
      ),
    },
    {
      resource: 'webhooks',
      displayName: 'Developer Webhooks',
      description: 'Scoped webhook endpoints and delivery logs',
      actions: ['read', 'create', 'update', 'delete', 'manage', '*'],
      attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'status'].map(
        (key) => ({
          name: key,
          path: `resource.${key}`,
          type: 'string' as const,
          description: `Webhook ${key}`,
        }),
      ),
    },
    {
      resource: 'support-tickets',
      displayName: 'Support Tickets',
      description: 'Scoped tenant support tickets and replies',
      actions: ['read', 'create', 'reply', 'update', '*'],
      attributes: [
        'id',
        'tenantId',
        'createdByMemberId',
        'departmentId',
        'shiftId',
        'status',
        'priority',
        'category',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Support ticket ${key}`,
      })),
    },
    {
      resource: 'onboarding',
      displayName: 'Workspace Onboarding',
      description: 'Workspace onboarding checklist progress',
      actions: ['read', 'update', '*'],
      attributes: ['id', 'tenantId', 'updatedByMemberId'].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Onboarding ${key}`,
      })),
    },
    {
      resource: 'chat',
      displayName: 'Tenant Team Chat',
      description: 'Scoped workspace chat channels, messages, and attachments',
      actions: ['read', 'create', 'update', 'write', '*'],
      attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'type'].map(
        (key) => ({
          name: key,
          path: `resource.${key}`,
          type: 'string' as const,
          description: `Chat channel ${key}`,
        }),
      ),
    },
    {
      resource: 'members',
      displayName: 'Workspace Members',
      description: 'Scoped team member directory, export, and lifecycle administration',
      actions: ['read', 'create', 'update', 'delete', 'export', '*'],
      attributes: [
        'id',
        'tenantId',
        'primaryDepartmentId',
        'shiftId',
        'managerMemberId',
        'status',
        'employmentType',
        'location',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Member ${key}`,
      })),
    },
    {
      resource: 'invitations',
      displayName: 'Workspace Invitations',
      description: 'Scoped pending and historical member invitations',
      actions: ['read', 'create', 'update', 'delete', '*'],
      attributes: [
        'id',
        'tenantId',
        'invitedByMemberId',
        'departmentId',
        'shiftId',
        'status',
        'roleId',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Invitation ${key}`,
      })),
    },
    {
      resource: 'audit',
      displayName: 'Audit Trail',
      description: 'Workspace security audit logs, exports, and retention policy',
      actions: ['read', 'export', 'manage', '*'],
      attributes: [
        'id',
        'tenantId',
        'userId',
        'actorUserId',
        'action',
        'entityType',
        'result',
        'source',
      ].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Audit log ${key}`,
      })),
    },
    {
      resource: 'policies',
      displayName: 'Access Policies',
      description: 'PBAC policy definitions and role attachments',
      actions: ['read', 'create', 'update', 'delete', '*'],
      attributes: ['id', 'tenantId', 'createdByMemberId', 'resource', 'action', 'effect'].map(
        (key) => ({
          name: key,
          path: `resource.${key}`,
          type: 'string' as const,
          description: `Policy ${key}`,
        }),
      ),
    },
    {
      resource: 'org',
      displayName: 'Organization Structure',
      description: 'Departments, shifts, reporting hierarchy, and member scopes',
      actions: ['read', 'create', 'update', 'delete', '*'],
      attributes: ['id', 'tenantId', 'name', 'code'].map((key) => ({
        name: key,
        path: `resource.${key}`,
        type: 'string' as const,
        description: `Organization ${key}`,
      })),
    },
  ],
  commonActorAttributes: COMMON_ACTOR_ATTRIBUTES,
  commonEnvAttributes: COMMON_ENV_ATTRIBUTES,
  operators: [
    {
      operator: '$isNull',
      description: 'Is explicitly null',
      supportedTypes: ['string', 'number', 'boolean', 'date', 'array'],
    },
    {
      operator: '$isNotNull',
      description: 'Is not null',
      supportedTypes: ['string', 'number', 'boolean', 'date', 'array'],
    },
    {
      operator: '$eq',
      description: 'Equal to',
      supportedTypes: ['string', 'number', 'boolean', 'date'],
    },
    {
      operator: '$ne',
      description: 'Not equal to',
      supportedTypes: ['string', 'number', 'boolean', 'date'],
    },
    {
      operator: '$in',
      description: 'In array',
      supportedTypes: ['string', 'number'],
    },
    {
      operator: '$nin',
      description: 'Not in array',
      supportedTypes: ['string', 'number'],
    },
    {
      operator: '$gt',
      description: 'Greater than',
      supportedTypes: ['number', 'date', 'string'],
    },
    {
      operator: '$gte',
      description: 'Greater than or equal to',
      supportedTypes: ['number', 'date', 'string'],
    },
    {
      operator: '$lt',
      description: 'Less than',
      supportedTypes: ['number', 'date', 'string'],
    },
    {
      operator: '$lte',
      description: 'Less than or equal to',
      supportedTypes: ['number', 'date', 'string'],
    },
    {
      operator: '$contains',
      description: 'Contains substring or array element',
      supportedTypes: ['string', 'array'],
    },
    {
      operator: '$startsWith',
      description: 'Starts with prefix',
      supportedTypes: ['string'],
    },
    {
      operator: '$assignedTo',
      description: 'Entity has an active EntityAssignment for the current member',
      supportedTypes: ['string'],
    },
    {
      operator: '$inTeamOf',
      description: 'Member column equals the actor or any descendant in MemberHierarchy',
      supportedTypes: ['string'],
    },
  ],
};

/**
 * Validates whether a resource string is known in the registry or wildcard.
 */
export function isValidResource(resource: string): boolean {
  if (resource === '*') return true;
  return PBAC_REGISTRY.resources.some((r) => r.resource === resource);
}

/**
 * Validates whether an action string is valid for a given resource.
 */
export function isValidAction(resource: string, action: string): boolean {
  if (action === '*') return true;
  if (resource === '*') return true;
  const def = PBAC_REGISTRY.resources.find((r) => r.resource === resource);
  if (!def) return false;
  return def.actions.includes(action);
}

/**
 * Validates whether an attribute path is valid for the given resource context.
 */
export function isValidAttributePath(resource: string, path: string): boolean {
  if (!path || typeof path !== 'string') return false;
  if (path.split('.').some((part) => ['__proto__', 'constructor', 'prototype'].includes(part)))
    return false;

  // Actor and env attributes are always valid across all resources
  if (COMMON_ACTOR_ATTRIBUTES.some((a) => a.path === path)) return true;
  if (COMMON_ENV_ATTRIBUTES.some((a) => a.path === path)) return true;
  if (path.startsWith('actor.attributes.')) return true;

  if (resource === '*') {
    // If wildcard resource, any attribute in any known resource is valid
    return PBAC_REGISTRY.resources.some((res) => res.attributes.some((attr) => attr.path === path));
  }

  const def = PBAC_REGISTRY.resources.find((r) => r.resource === resource);
  if (!def) return false;
  return def.attributes.some((attr) => attr.path === path);
}

/** Validate saved and incoming trees before they can influence authorization. */
export function arePolicyConditionsValid(resource: string, tree: unknown, depth = 0): boolean {
  if (depth > 5 || !tree || typeof tree !== 'object' || Array.isArray(tree)) return false;
  const node = tree as Record<string, unknown>;
  if (node.always === true) return Object.keys(node).length === 1;
  if (typeof node.attribute === 'string') {
    if (!node.attribute.startsWith('resource.') || !isValidAttributePath(resource, node.attribute))
      return false;
    if (!PBAC_REGISTRY.operators.some((item) => item.operator === node.operator)) return false;
    if (
      typeof node.value === 'string' &&
      /^(actor|env)\./.test(node.value) &&
      !isValidAttributePath(resource, node.value)
    )
      return false;
    return Object.keys(node).every((key) => ['attribute', 'operator', 'value'].includes(key));
  }
  const groups = Object.entries(node);
  return (
    groups.length > 0 &&
    groups.every(
      ([key, children]) =>
        ['all', 'any', 'none'].includes(key) &&
        Array.isArray(children) &&
        children.length > 0 &&
        children.length <= 50 &&
        children.every((child) => arePolicyConditionsValid(resource, child, depth + 1)),
    )
  );
}
