import { and, eq, inArray, type SQL } from 'drizzle-orm';
import { PgColumn } from 'drizzle-orm/pg-core';

import { groupPolicies, policies, Policy, rolePolicies } from '@/db/schema/access/policies';
import { primaryTenantPolicyDb } from '@/db/tenancy/context';
import { authorizationCacheKey, invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { cache } from '@/lib/cache';
import { policyEnvironment } from '@/modules/access/pbac/context/policy-environment';
import { withPolicyAssignments } from '@/modules/access/pbac/context/policy-target';
import { compilePoliciesToSqlScope } from '@/modules/access/pbac/engine/pbac.compiler';
import { evaluatePolicies } from '@/modules/access/pbac/engine/pbac.evaluator';
import {
  ActorContext,
  CompiledScope,
  EvaluationResult,
  PolicyEvaluationContext,
} from '@/modules/access/pbac/engine/pbac.types';
import {
  arePolicyConditionsValid,
  PBAC_REGISTRY,
} from '@/modules/access/pbac/registry/pbac.registry';

import { normalizePolicyConditions } from './pbac-conditions';

const PBAC_CACHE_TTL = 300; // 5 minutes
const LEGACY_RESOURCE_ALIASES: ReadonlyMap<string, string> = new Map([
  ['whatsapp_templates', 'whatsapp-templates'],
  ['whatsapp_conversations', 'whatsapp-conversations'],
]);

/** Exact legacy module names and `{ scope }` conditions retain their grants/denies cleanly. */
function canonicalStoredPolicy(policy: Policy): Policy {
  const resource = LEGACY_RESOURCE_ALIASES.get(policy.resource) ?? policy.resource;
  const conditions = normalizePolicyConditions(resource, policy.conditions);
  return resource !== policy.resource || conditions !== policy.conditions
    ? { ...policy, resource, conditions }
    : policy;
}

function getRolePoliciesCacheKey(tenantId: string, roleId: string): string {
  return `pbac:role:${tenantId}:${roleId}`;
}

function getGroupPoliciesCacheKey(tenantId: string, groupId: string): string {
  return `pbac:group:${tenantId}:${groupId}`;
}

/**
 * Policy-based access control service managing cached role, group, and tenant policy evaluation.
 */
export class PbacService {
  /**
   * Fetches all active policies attached to a given role within a tenant.
   * Utilizes Redis cache-aside with mutex stampede protection.
   */
  async getPoliciesForRole(tenantId: string, roleId: string): Promise<Policy[]> {
    const cacheKey = await authorizationCacheKey(
      tenantId,
      getRolePoliciesCacheKey(tenantId, roleId),
    );

    return cache.wrap(cacheKey, PBAC_CACHE_TTL, async () => {
      const rows = await primaryTenantPolicyDb(tenantId)
        .select({ policy: policies })
        .from(rolePolicies)
        .innerJoin(policies, eq(rolePolicies.policyId, policies.id))
        .where(
          and(
            eq(rolePolicies.roleId, roleId),
            eq(rolePolicies.tenantId, tenantId),
            eq(policies.isActive, true),
          ),
        );

      return rows?.map((r) => r.policy) ?? [];
    });
  }

  /**
   * Fetches all active policies directly bound to a tenant user group.
   */
  async getPoliciesForGroup(tenantId: string, groupId: string): Promise<Policy[]> {
    const cacheKey = await authorizationCacheKey(
      tenantId,
      getGroupPoliciesCacheKey(tenantId, groupId),
    );

    return cache.wrap(cacheKey, PBAC_CACHE_TTL, async () => {
      const rows = await primaryTenantPolicyDb(tenantId)
        .select({ policy: policies })
        .from(groupPolicies)
        .innerJoin(policies, eq(groupPolicies.policyId, policies.id))
        .where(
          and(
            eq(groupPolicies.groupId, groupId),
            eq(groupPolicies.tenantId, tenantId),
            eq(policies.isActive, true),
          ),
        );

      return rows?.map((r) => r.policy) ?? [];
    });
  }

  /**
   * Fetches and aggregates all active policies across roles and direct group bindings.
   * Filters by target resource and action.
   */
  async getEffectivePolicies(
    tenantId: string,
    roleIds: string[],
    resource: string,
    action: string,
    groupIds?: string[],
  ): Promise<Policy[]> {
    const hasRoles = Boolean(roleIds && roleIds.length > 0);
    const hasGroups = Boolean(groupIds && groupIds.length > 0);
    if (!hasRoles && !hasGroups) {
      return [];
    }

    const [allRolePolicies, allGroupPolicies] = await Promise.all([
      hasRoles
        ? Promise.all(roleIds.map((rid) => this.getPoliciesForRole(tenantId, rid)))
        : Promise.resolve([]),
      hasGroups
        ? Promise.all((groupIds ?? []).map((gid) => this.getPoliciesForGroup(tenantId, gid)))
        : Promise.resolve([]),
    ]);

    // Deduplicate policies by ID
    const policyMap = new Map<string, Policy>();
    for (const list of [...allRolePolicies, ...allGroupPolicies]) {
      for (const stored of list ?? []) {
        const policy = canonicalStoredPolicy(stored);
        if (
          (policy?.resource === resource || policy?.resource === '*') &&
          (policy?.action === action || policy?.action === '*')
        ) {
          policyMap.set(policy.id, policy);
        }
      }
    }

    return Array.from(policyMap.values());
  }

  /**
   * Coarse UI hints for policies that may allow an action. Actual requests still
   * evaluate the full policy set against the actor, record, and environment.
   */
  async getPossiblePermissions(
    tenantId: string,
    roleIds: string[],
    resource: string,
    groupIds: string[] = [],
  ): Promise<string[]> {
    const definition = PBAC_REGISTRY.resources.find((entry) => entry.resource === resource);
    if (!definition) return [];
    const bound = await Promise.all([
      ...roleIds.map((roleId) => this.getPoliciesForRole(tenantId, roleId)),
      ...groupIds.map((groupId) => this.getPoliciesForGroup(tenantId, groupId)),
    ]);
    const all = bound
      .flat()
      .map(canonicalStoredPolicy)
      .filter(
        (policy) => policy.isActive && (policy.resource === resource || policy.resource === '*'),
      );
    const allows = all.filter(
      (policy) =>
        policy.effect === 'allow' && arePolicyConditionsValid(policy.resource, policy.conditions),
    );

    return definition.actions
      .filter(
        (action) =>
          !all.some(
            (policy) =>
              policy.effect === 'deny' &&
              (policy.action === action || policy.action === '*') &&
              (!arePolicyConditionsValid(policy.resource, policy.conditions) ||
                (policy.tenantId === null &&
                  (policy.conditions as { always?: boolean })?.always === true)),
          ) &&
          allows.some(
            (policy) =>
              (policy.resource === resource || policy.resource === '*') &&
              (policy.action === action || policy.action === '*'),
          ),
      )
      .map((action) => `${resource}:${action}`);
  }

  /**
   * Evaluates access for an actor against a target resource.
   */
  async evaluateAccess(
    tenantId: string,
    roleIds: string[],
    resourceType: string,
    action: string,
    context: PolicyEvaluationContext,
  ): Promise<EvaluationResult> {
    const effectivePolicies = await this.getEffectivePolicies(
      tenantId,
      roleIds,
      resourceType,
      action,
      context.actor?.groupIds,
    );

    const needsAssignments = effectivePolicies.some((policy) =>
      JSON.stringify(policy.conditions).includes('"$assignedTo"'),
    );
    const target =
      needsAssignments && context.resource
        ? await withPolicyAssignments(tenantId, resourceType, context.resource)
        : context.resource;
    return evaluatePolicies(effectivePolicies, {
      ...context,
      resource: target,
      env: policyEnvironment(context.env),
    });
  }

  /**
   * Compiles SQL query scope for list queries over a resource.
   */
  async compileQueryScope(
    tenantId: string,
    roleIds: string[],
    resourceType: string,
    action: string,
    tableColumns: Record<string, PgColumn | SQL>,
    actorContext: ActorContext,
  ): Promise<CompiledScope> {
    const effectivePolicies = await this.getEffectivePolicies(
      tenantId,
      roleIds,
      resourceType,
      action,
      actorContext?.groupIds,
    );

    return compilePoliciesToSqlScope(effectivePolicies, tableColumns, actorContext);
  }

  /**
   * Invalidates cached policies for a role.
   */
  async invalidateRolePoliciesCache(tenantId: string, _roleId: string): Promise<void> {
    await invalidateAuthorizationCache(tenantId);
  }

  /**
   * Invalidates cached policies directly bound to a group.
   */
  async invalidateGroupPoliciesCache(tenantId: string, _groupId: string): Promise<void> {
    await invalidateAuthorizationCache(tenantId);
  }

  /**
   * Invalidates all PBAC role and group policy caches for a tenant.
   */
  async invalidateTenantCache(tenantId: string): Promise<void> {
    await invalidateAuthorizationCache(tenantId);
  }
}

export const pbacService = new PbacService();
