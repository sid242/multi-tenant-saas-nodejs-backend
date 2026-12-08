import { getTableColumns, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { compilePoliciesToSqlScope } from '@/modules/access/pbac/engine/pbac.compiler';
import {
  evaluatePlatformPolicies,
  getPlatformPolicies,
} from '@/modules/access/pbac/platform-policy.service';
import {
  arePlatformPolicyConditionsValid,
  PLATFORM_POLICY_TABLES,
} from '@/modules/access/pbac/registry/platform-pbac.registry';

export type PlatformReader = NonNullable<Request['staff']>;

export function hasPlatformReadPermission(staff: PlatformReader, permission: string): boolean {
  return (
    staff.roleKey === 'SUPER_ADMIN' ||
    staff.permissions?.some((key) => key === '*' || key === permission) === true
  );
}

/** Aggregates and search must apply a separate policy scope for each source. */
export async function platformReadScope(staff: PlatformReader, permission: string) {
  if (!hasPlatformReadPermission(staff, permission)) return sql`false`;
  const policies = await getPlatformPolicies(staff.id, staff.roleId, permission);
  if (!policies.length) return undefined;
  const resource = permission.split(':')[0];
  const target = resource ? PLATFORM_POLICY_TABLES[resource] : undefined;
  if (!target) return evaluatePlatformPolicies(policies, staff.id) ? undefined : sql`false`;
  return (
    compilePoliciesToSqlScope(
      policies,
      getTableColumns(target.table),
      { userId: staff.id, roleKeys: [] },
      arePlatformPolicyConditionsValid,
    ).sqlClause ?? sql`false`
  );
}
