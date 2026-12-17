import type { PolicyConditionTree } from './engine/pbac.types';
import { PBAC_REGISTRY } from './registry/pbac.registry';

export type PolicyScopeTemplateKey =
  | 'OWN'
  | 'ASSIGNED'
  | 'OWN_OR_ASSIGNED'
  | 'TEAM'
  | 'DEPARTMENT'
  | 'SHIFT'
  | 'GEO'
  | 'DEPARTMENT_AND_SHIFT'
  | 'ALL';

const LEGACY_SCOPE_MAP: Readonly<Record<string, PolicyScopeTemplateKey>> = {
  own: 'OWN',
  assigned: 'ASSIGNED',
  own_or_assigned: 'OWN_OR_ASSIGNED',
  team: 'TEAM',
  department: 'DEPARTMENT',
  shift: 'SHIFT',
  geo: 'GEO',
  department_and_shift: 'DEPARTMENT_AND_SHIFT',
  all: 'ALL',
};

const TEAM_CREATOR_RESOURCES = new Set([
  'files',
  'groups',
  'addresses',
  'reports',
  'email-templates',
  'email-delivery-logs',
  'email-suppressions',
  'api-keys',
  'webhooks',
  'support-tickets',
  'chat',
  'members',
  'invitations',
  'policies',
  'whatsapp-templates',
  'whatsapp-campaigns',
  'whatsapp-accounts',
  'whatsapp-contacts',
  'activity',
]);

/**
 * Expands a named template scope key into a canonical PBAC condition tree for the given resource.
 */
export function buildTemplateConditionTree(
  templateKey: PolicyScopeTemplateKey,
  resource: string,
): PolicyConditionTree {
  const entityType = resource === 'leads' ? 'Lead' : resource;
  const ownAttrByResource: Record<string, string> = {
    activity: 'resource.actorMemberId',
    members: 'resource.id',
    invitations: 'resource.invitedByMemberId',
    onboarding: 'resource.updatedByMemberId',
  };
  const ownAttr = ownAttrByResource[resource] ?? 'resource.createdByMemberId';
  const ownCond = {
    attribute: ownAttr,
    operator: '$eq' as const,
    value: 'actor.memberId',
  };
  const assignedCond = {
    any: [
      ...(PBAC_REGISTRY.resources
        .find((entry) => entry.resource === resource)
        ?.attributes.some((field) => field.path === 'resource.assignedMemberId')
        ? [
            {
              attribute: 'resource.assignedMemberId',
              operator: '$eq' as const,
              value: 'actor.memberId',
            },
          ]
        : []),
      {
        attribute: 'resource.id',
        operator: '$assignedTo' as const,
        value: entityType,
      },
    ],
  };
  const deptCond = {
    attribute:
      resource === 'leads'
        ? 'resource.departmentScopeId'
        : resource === 'members'
          ? 'resource.primaryDepartmentId'
          : 'resource.departmentId',
    operator: '$in' as const,
    value: 'actor.departmentIds',
  };
  const shiftCond = {
    attribute: 'resource.shiftId',
    operator: '$in' as const,
    value: 'actor.shiftIds',
  };

  switch (templateKey) {
    case 'OWN':
      return ownCond;
    case 'ASSIGNED':
      return assignedCond;
    case 'OWN_OR_ASSIGNED':
      return { any: [ownCond, assignedCond] };
    case 'TEAM':
      if (TEAM_CREATOR_RESOURCES.has(resource)) {
        return {
          attribute: ownAttr,
          operator: '$in',
          value: 'actor.teamMemberIds',
        };
      }
      return {
        attribute: 'resource.assignedMemberId',
        operator: '$inTeamOf',
        value: 'actor.memberId',
      };
    case 'DEPARTMENT':
      return deptCond;
    case 'SHIFT':
      return shiftCond;
    case 'GEO':
      if (resource === 'leads') {
        return {
          any: ['countryGeoId', 'stateGeoId', 'districtGeoId', 'localityGeoId'].map((key) => ({
            attribute: `resource.${key}`,
            operator: '$in' as const,
            value: 'actor.geoIds',
          })),
        };
      }
      if (resource === 'addresses') {
        return {
          any: ['stateGeoId', 'districtGeoId', 'localityGeoId'].map((key) => ({
            attribute: `resource.${key}`,
            operator: '$in' as const,
            value: 'actor.geoIds',
          })),
        };
      }
      return {
        attribute: 'resource.regionId',
        operator: '$in',
        value: 'actor.geoIds',
      };
    case 'DEPARTMENT_AND_SHIFT':
      return { all: [deptCond, shiftCond] };
    case 'ALL':
      if (resource === 'roles') return { always: true };
      return {
        attribute: 'resource.tenantId',
        operator: '$eq',
        value: 'actor.tenantId',
      };
  }
}

/**
 * Resolves a legacy `{ scope: string }` condition object into its canonical condition tree key.
 */
export function resolveLegacyScopeKey(conditions: unknown): PolicyScopeTemplateKey | null {
  if (!conditions || typeof conditions !== 'object' || Array.isArray(conditions)) {
    return null;
  }
  const obj = conditions as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== 1 || typeof obj.scope !== 'string') {
    return null;
  }
  return LEGACY_SCOPE_MAP[obj.scope.trim().toLowerCase()] ?? null;
}

/**
 * Normalizes legacy `{ scope: "..." }` condition objects into canonical structured PBAC trees.
 * Structured trees are returned unchanged.
 */
export function normalizePolicyConditions(
  resource: string,
  conditions: unknown,
): PolicyConditionTree {
  const scopeKey = resolveLegacyScopeKey(conditions);
  if (!scopeKey) return conditions as PolicyConditionTree;
  return buildTemplateConditionTree(scopeKey, resource);
}
