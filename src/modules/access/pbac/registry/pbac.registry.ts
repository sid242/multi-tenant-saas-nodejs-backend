import { groupResource } from '@/modules/access/groups/groups.resource';
import { memberResource } from '@/modules/access/members/members.resource';
import { policyResource } from '@/modules/access/pbac/admin/policies.resource';
import { roleResource } from '@/modules/access/rbac/roles.resource';
import { addressResource } from '@/modules/addresses/addresses.resource';
import { activityResource, usageResource } from '@/modules/analytics/activity.resource';
import { reportResource } from '@/modules/analytics/reports.resource';
import { chatResource } from '@/modules/chat/chat.resource';
import { apiKeyResource, webhookResource } from '@/modules/developers/developers.resources';
import {
  emailDeliveryResource,
  emailSuppressionResource,
  emailTemplateResource,
} from '@/modules/email-templates/email-templates.resource';
import { invitationResource } from '@/modules/identity/invitations/invitations.resource';
import { leadResource } from '@/modules/leads/leads.resource';
import {
  onboardingResource,
  supportTicketResource,
} from '@/modules/onboarding/onboarding.resource';
import { tenantResource } from '@/modules/tenants/tenants.resource';
import {
  whatsAppAccountResource,
  whatsAppCampaignResource,
  whatsAppContactResource,
  whatsAppConversationResource,
  whatsAppTemplateResource,
  whatsAppUsageResource,
} from '@/modules/whatsapp/whatsapp-policy.resources';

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
    whatsAppContactResource,
    whatsAppAccountResource,
    whatsAppUsageResource,
    whatsAppConversationResource,
    activityResource,
    usageResource,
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
    addressResource,
    whatsAppTemplateResource,
    whatsAppCampaignResource,
    emailTemplateResource,
    reportResource,
    groupResource,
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
    leadResource,
    tenantResource,
    {
      resource: 'billing',
      displayName: 'Billing & Subscriptions',
      description: 'Payment orders, invoices, and subscriptions',
      actions: ['read', 'manage', 'checkout', '*'],
      attributes: [
        {
          name: 'Tenant ID',
          path: 'resource.tenantId',
          type: 'string',
          description: 'Workspace owning the billing record',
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
    roleResource,
    emailDeliveryResource,
    emailSuppressionResource,
    apiKeyResource,
    webhookResource,
    supportTicketResource,
    onboardingResource,
    chatResource,
    memberResource,
    invitationResource,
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
    policyResource,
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
  if (!isValidResource(resource)) return false;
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
    const definitions = PBAC_REGISTRY.resources
      .filter((item) => resource === '*' || item.resource === resource)
      .flatMap((item) => item.attributes.filter((attribute) => attribute.path === node.attribute));
    const operator = PBAC_REGISTRY.operators.find((item) => item.operator === node.operator);
    if (
      !operator ||
      definitions.length === 0 ||
      definitions.some((item) => !operator.supportedTypes.includes(item.type))
    )
      return false;
    if (
      node.operator !== '$isNull' &&
      node.operator !== '$isNotNull' &&
      node.operator !== '$inTeamOf'
    ) {
      const dynamic = typeof node.value === 'string' && /^(actor|env)\./.test(node.value);
      const reference = dynamic
        ? [...COMMON_ACTOR_ATTRIBUTES, ...COMMON_ENV_ATTRIBUTES].find(
            (item) => item.path === node.value,
          )
        : undefined;
      if (dynamic && !reference) return false;
      const isList = node.operator === '$in' || node.operator === '$nin';
      if (reference) {
        if (
          isList
            ? reference.type !== 'array'
            : definitions.some((item) => item.type !== reference.type)
        )
          return false;
        if (
          isList &&
          definitions.some(
            (item) =>
              item.type !==
              ([
                'actor.geoIds',
                'actor.geoStateIds',
                'actor.geoDistrictIds',
                'actor.geoLocalityIds',
              ].includes(reference.path)
                ? 'number'
                : 'string'),
          )
        )
          return false;
      } else if (isList) {
        if (
          !Array.isArray(node.value) ||
          !node.value.every((value) => definitions.every((item) => typeof value === item.type))
        )
          return false;
      } else if (
        definitions.some((item) => {
          if (item.type === 'date')
            return typeof node.value !== 'string' || Number.isNaN(Date.parse(node.value));
          return typeof node.value !== item.type;
        })
      )
        return false;
    }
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
