import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { env } from '@/config/env';
import { policies, tenants } from '@/db/schema';

const migrationUrl = env.DATABASE_MIGRATION_URL ?? env.DATABASE_URL;
if (
  env.NODE_ENV !== 'test' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(new URL(migrationUrl).hostname)
) {
  throw new Error('Policy RLS preparation tests require a local test database');
}

// Enabling RLS requires the table owner; the normal CI fixture role is intentionally unprivileged.
const migrationClient = postgres(migrationUrl, { max: 1 });
const db = drizzle({ client: migrationClient });

after(async () => {
  await migrationClient.end({ timeout: 5 });
});

test('prepared policy RLS isolates tenants and permits the platform role when activated', async () => {
  const prepared = await db.execute<{ tablename: string; policyname: string }>(sql`
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN ('Policy', 'RolePolicy', 'GroupPolicy')
  `);
  for (const table of ['Policy', 'RolePolicy', 'GroupPolicy']) {
    assert.ok(
      prepared.some(
        (row) => row.tablename === table && row.policyname === 'tenant_isolation_policy',
      ),
    );
    assert.ok(
      prepared.some(
        (row) => row.tablename === table && row.policyname === 'platform_bypass_policy',
      ),
    );
  }
  const rollback = new Error('rollback fixture');
  try {
    await db.transaction(async (tx) => {
      const first = randomUUID();
      const second = randomUUID();
      await tx.insert(tenants).values([
        { id: first, name: 'RLS first', slug: `rls-first-${first}` },
        { id: second, name: 'RLS second', slug: `rls-second-${second}` },
      ]);
      await tx.insert(policies).values([
        {
          tenantId: first,
          name: 'First',
          resource: '*',
          action: '*',
          conditions: { always: true },
        },
        {
          tenantId: second,
          name: 'Second',
          resource: '*',
          action: '*',
          conditions: { always: true },
        },
      ]);
      await tx.execute(sql`ALTER TABLE "Policy" ENABLE ROW LEVEL SECURITY`);
      await tx.execute(sql`ALTER TABLE "Policy" FORCE ROW LEVEL SECURITY`);
      await tx.execute(sql`SET LOCAL ROLE tenant_app_role`);
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${first}, true)`);
      const tenantRows = await tx.select({ tenantId: policies.tenantId }).from(policies);
      assert.deepEqual(
        tenantRows.map((row) => row.tenantId),
        [first],
      );
      await tx.execute(sql`RESET ROLE`);
      await tx.execute(sql`SET LOCAL ROLE app_platform_role`);
      const platformRows = await tx.select({ tenantId: policies.tenantId }).from(policies);
      assert.ok(platformRows.some((row) => row.tenantId === first));
      assert.ok(platformRows.some((row) => row.tenantId === second));
      throw rollback;
    });
    assert.fail('The fixture transaction must roll back');
  } catch (error) {
    if (error !== rollback) throw error;
  }
});

test('all prepared policy tables can enable and force RLS in one transaction', async () => {
  const rollback = new Error('rollback RLS activation rehearsal');
  try {
    await db.transaction(async (tx) => {
      for (const table of ['Policy', 'RolePolicy', 'GroupPolicy']) {
        await tx.execute(sql.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`));
        await tx.execute(sql.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`));
      }
      const rows = await tx.execute<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(sql`
        SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE relname IN ('Policy', 'RolePolicy', 'GroupPolicy')
      `);
      assert.equal(rows.length, 3);
      assert.ok(rows.every((row) => row.relrowsecurity && row.relforcerowsecurity));
      throw rollback;
    });
    assert.fail('The rehearsal transaction must roll back');
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
