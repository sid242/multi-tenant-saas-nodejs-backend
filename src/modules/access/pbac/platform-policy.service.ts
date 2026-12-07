import { and, eq, inArray, isNull, or } from 'drizzle-orm';

import {
  groupPolicies,
  platformRolePolicies,
  policies,
  userGroupPlatformRoles,
  type Policy,
} from '@/db/schema/access/policies';
import { userGroupMembers, userGroups } from '@/db/schema/identity/user-groups';
import { platformRoles } from '@/db/schema/platform/platform-roles';
import { primaryPlatformPolicyDb } from '@/db/tenancy/context';
import { policyEnvironment } from '@/modules/access/pbac/context/policy-environment';
import { evaluatePolicies } from '@/modules/access/pbac/engine/pbac.evaluator';
import { arePlatformPolicyConditionsValid } from '@/modules/access/pbac/registry/platform-pbac.registry';

/** Enforce policies bound to the staff member's role and active groups.
 * No binding preserves the existing RBAC decision. Record-dependent policies fail closed
 * until a trusted target loader is available for the protected route.
 */
export async function getPlatformPolicies(
  staffId: string,
  roleId: string,
  permission: string,
): Promise<Policy[]> {
  const db = primaryPlatformPolicyDb();
  const [resource, action] = permission.split(':');
  if (!resource || !action) return [];
  const groups = await db
    .select({ groupId: userGroups.id, roleId: platformRoles.id })
    .from(userGroupMembers)
    .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
    .leftJoin(userGroupPlatformRoles, eq(userGroupPlatformRoles.groupId, userGroups.id))
    .leftJoin(
      platformRoles,
      and(eq(platformRoles.id, userGroupPlatformRoles.roleId), eq(platformRoles.isActive, true)),
    )
    .where(
      and(
        eq(userGroupMembers.staffId, staffId),
        eq(userGroups.scope, 'PLATFORM'),
        eq(userGroups.status, 'ACTIVE'),
      ),
    );
  const groupIds = [...new Set(groups.map((row) => row.groupId))];
  const roleIds = [
    ...new Set([roleId, ...groups.filter((row) => row.roleId).map((row) => row.roleId!)]),
  ];
  const filters = and(
    isNull(policies.tenantId),
    eq(policies.isActive, true),
    or(eq(policies.resource, resource), eq(policies.resource, '*')),
    or(eq(policies.action, action), eq(policies.action, '*')),
  );
  const rolePolicies = await db
    .select({ policy: policies })
    .from(platformRolePolicies)
    .innerJoin(policies, eq(platformRolePolicies.policyId, policies.id))
    .where(and(inArray(platformRolePolicies.roleId, roleIds), filters));
  const directPolicies =
    groupIds.length === 0
      ? []
      : await db
          .select({ policy: policies })
          .from(groupPolicies)
          .innerJoin(policies, eq(groupPolicies.policyId, policies.id))
          .where(
            and(inArray(groupPolicies.groupId, groupIds), isNull(groupPolicies.tenantId), filters),
          );
  const bound = [
    ...new Map(
      [...rolePolicies, ...directPolicies].map(({ policy }) => [policy.id, policy]),
    ).values(),
  ];
  return bound;
}

export async function platformPoliciesAllow(
  staffId: string,
  roleId: string,
  permission: string,
): Promise<boolean> {
  return evaluatePlatformPolicies(await getPlatformPolicies(staffId, roleId, permission), staffId);
}

export function evaluatePlatformPolicies(
  bound: Policy[],
  staffId: string,
  resource?: Record<string, unknown>,
): boolean {
  if (bound.length === 0) return true;
  if (
    !resource &&
    bound.some(
      (policy) =>
        !policy.conditions ||
        typeof policy.conditions !== 'object' ||
        !('always' in policy.conditions),
    )
  )
    return false;
  return evaluatePolicies(
    bound,
    { actor: { userId: staffId, roleKeys: [] }, resource, env: policyEnvironment() },
    arePlatformPolicyConditionsValid,
  ).allowed;
}
