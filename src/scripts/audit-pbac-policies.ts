import { and, eq, isNull, sql } from 'drizzle-orm';

import { closeDb, db, type Database } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { policies, tenants } from '@/db/schema';
import { drainDedicatedPools, getTenantDb } from '@/db/tenancy/tenant-db';
import { isValidPlatformPolicyTarget } from '@/modules/access/pbac/admin/policies.dto';
import {
  arePolicyConditionsValid,
  isValidAction,
} from '@/modules/access/pbac/registry/pbac.registry';
import { arePlatformPolicyConditionsValid } from '@/modules/access/pbac/registry/platform-pbac.registry';

async function auditDatabase(executor: Database, database: string): Promise<void> {
  const report = await executor.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE app_platform_role`);
    const rows = await tx
      .select({
        id: policies.id,
        tenantId: policies.tenantId,
        resource: policies.resource,
        action: policies.action,
        effect: policies.effect,
        isActive: policies.isActive,
        conditions: policies.conditions,
      })
      .from(policies);
    const invalid = rows
      .filter((policy) =>
        policy.tenantId === null
          ? !isValidPlatformPolicyTarget(policy.resource, policy.action) ||
            !arePlatformPolicyConditionsValid(policy.resource, policy.conditions)
          : !isValidAction(policy.resource, policy.action) ||
            !arePolicyConditionsValid(policy.resource, policy.conditions),
      )
      .map(({ conditions: _conditions, ...policy }) => policy);
    const rls = await tx.execute(sql`SELECT relname AS table, relrowsecurity AS enabled,
    relforcerowsecurity AS forced FROM pg_class WHERE oid IN
    ('public."Policy"'::regclass, 'public."RolePolicy"'::regclass, 'public."GroupPolicy"'::regclass)`);
    return { database, checked: rows.length, invalid, rls };
  });
  process.stdout.write(`${JSON.stringify(report)}\n`);
  if (report.invalid.length > 0) process.exitCode = 1;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--all-databases')) throw new Error('Unknown audit option');
  await auditDatabase(db, 'primary');
  if (!args.includes('--all-databases')) return;
  const dedicated = await db
    .select()
    .from(tenants)
    .where(and(eq(tenants.databaseMode, 'dedicated'), isNull(tenants.deletedAt)));
  for (const tenant of dedicated) {
    if (!tenant.databaseKey) throw new Error('Dedicated database routing is incomplete');
    try {
      const executor = await getTenantDb({
        ...tenant,
        databaseKey: tenant.databaseKey,
        metadata: tenant.metadata as Record<string, unknown> | null,
      });
      await auditDatabase(executor, tenant.id);
    } finally {
      await drainDedicatedPools();
    }
  }
  process.stdout.write(`${JSON.stringify({ dedicatedDatabasesAudited: dedicated.length })}\n`);
}

main()
  .catch(() => {
    process.stderr.write(
      'Policy audit failed; inspect database connectivity and migration state.\n',
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([drainDedicatedPools(), closeDb(), closeRedisClients()]);
  });
