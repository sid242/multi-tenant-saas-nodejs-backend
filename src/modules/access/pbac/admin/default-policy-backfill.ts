import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import { platformAuditLogs, policies, rolePolicies, roles, tenants } from '@/db/schema';
import { primaryDbHandle } from '@/db/tenancy/context';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { AppError } from '@/lib/errors';

/** Never widen a workspace that has any configured policy, including an inactive one. */
export async function backfillTenantDefaultPolicies(tenantId: string, apply = false) {
  const result = await primaryDbHandle().transaction(async (tx) => {
    const [tenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(and(eq(tenants.id, tenantId), isNull(tenants.deletedAt)))
      .for('update');
    if (!tenant) throw AppError.notFound('Workspace not found');
    await tx.execute(sql`SET LOCAL ROLE app_platform_role`);
    const existing = await tx
      .select({ id: policies.id })
      .from(policies)
      .where(eq(policies.tenantId, tenantId))
      .limit(1);
    if (existing.length > 0) return { tenantId, status: 'skipped_configured' as const, created: 0 };
    const defaults = await tx
      .select({ id: roles.id, code: roles.code })
      .from(roles)
      .where(
        and(
          isNull(roles.tenantId),
          eq(roles.scope, 'TENANT'),
          eq(roles.isSystem, true),
          eq(roles.isActive, true),
          inArray(roles.code, ['ADMIN', 'MEMBER', 'VIEWER']),
        ),
      );
    if (defaults.length !== 3)
      throw AppError.conflict('Seed active default roles before backfilling policies');
    if (!apply) return { tenantId, status: 'eligible' as const, created: 0 };
    for (const role of defaults) {
      const [policy] = await tx
        .insert(policies)
        .values({
          tenantId,
          name: `Default ${role.code} access`,
          description:
            'Allows operations already granted by the role; replace with scoped policies as needed.',
          resource: '*',
          action: '*',
          effect: 'allow',
          conditions: { always: true },
          priority: 0,
        })
        .returning({ id: policies.id });
      if (!policy) throw AppError.internal('Default policy could not be created');
      await tx.insert(rolePolicies).values({ tenantId, roleId: role.id, policyId: policy.id });
    }
    // Audit ingestion uses the login role, which already owns the audited write path.
    // Keep the audit and policy changes in the same transaction without granting this
    // policy-only database role additional privileges on the audit table.
    await tx.execute(sql`RESET ROLE`);
    await tx.insert(platformAuditLogs).values({
      action: 'policy.defaults.backfilled',
      targetType: 'Tenant',
      targetId: tenantId,
      metadata: { tenantId, roleCodes: defaults.map((role) => role.code) },
    });
    return { tenantId, status: 'backfilled' as const, created: defaults.length };
  });
  if (apply) await invalidateAuthorizationCache(tenantId);
  return result;
}
