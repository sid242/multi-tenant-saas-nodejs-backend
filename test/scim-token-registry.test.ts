import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db, type Database } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { tenants, tenantScimTokens } from '@/db/schema';
import { runWithTenantDb } from '@/db/tenancy/context';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { backfillScimTokens } from '@/modules/identity/sso/scim-token-backfill';
import { ssoRepo } from '@/modules/identity/sso/sso.repository';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('unknown and unconfigured dedicated workspaces never route to the shared pool', async () => {
  await assert.rejects(getTenantDb(randomUUID()), { status: 404 });
  await assert.rejects(getTenantDb({ id: randomUUID(), databaseMode: 'dedicated' }), {
    status: 503,
  });
});

test('legacy backfill copies missing tokens and imports revocation without reactivating central tokens', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'SCIM legacy', slug: `legacy-${randomUUID()}` })
    .returning();
  assert.ok(tenant);
  const existing = await ssoRepo.createScimToken({
    tenantId: tenant.id,
    name: 'Existing',
    tokenHash: randomUUID(),
    tokenPrefix: 'fixture',
  });
  const centralRevoked = await ssoRepo.createScimToken({
    tenantId: tenant.id,
    name: 'Revoked',
    tokenHash: randomUUID(),
    tokenPrefix: 'fixture',
    status: 'REVOKED',
  });
  const legacyId = randomUUID();
  await db.transaction(async (source) => {
    // A connection-local legacy inventory lets the test exercise two independent
    // stores without modifying any persistent dedicated tenant database.
    await source.execute(
      sql`CREATE TEMP TABLE tenant_scim_tokens (LIKE public.tenant_scim_tokens INCLUDING DEFAULTS) ON COMMIT DROP`,
    );
    await source.execute(sql`GRANT SELECT, UPDATE ON tenant_scim_tokens TO app_platform_role`);
    await source.insert(tenantScimTokens).values([
      { ...existing, status: 'REVOKED' },
      { ...centralRevoked, status: 'ACTIVE' },
      {
        id: legacyId,
        tenantId: tenant.id,
        name: 'Legacy',
        tokenHash: randomUUID(),
        tokenPrefix: 'fixture',
      },
    ]);
    assert.equal(await backfillScimTokens(tenant.id, source as unknown as Database), 1);
    assert.equal(await backfillScimTokens(tenant.id, source as unknown as Database), 0);
    // An ID collision with another secret must not overwrite a rotated credential.
    await source
      .update(tenantScimTokens)
      .set({ tokenHash: randomUUID() })
      .where(eq(tenantScimTokens.id, existing.id));
    await assert.rejects(
      backfillScimTokens(tenant.id, source as unknown as Database),
      /SCIM registry conflict/,
    );
  });
  assert.equal((await ssoRepo.findScimTokenById(tenant.id, existing.id))?.status, 'REVOKED');
  assert.equal((await ssoRepo.findScimTokenById(tenant.id, centralRevoked.id))?.status, 'REVOKED');
  assert.equal((await ssoRepo.findScimTokenById(tenant.id, legacyId))?.status, 'ACTIVE');
});

test('SCIM management and authentication use one registry independently of the dedicated tenant handle', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'SCIM registry', slug: `registry-${randomUUID()}` })
    .returning();
  assert.ok(tenant);
  const dedicated = new Proxy({} as Database, {
    get() {
      throw new Error('Credential operation accessed dedicated storage');
    },
  });
  const hash = randomUUID();
  let id = '';
  await runWithTenantDb(
    { tenantId: tenant.id, db: dedicated, databaseMode: 'dedicated' },
    async () => {
      const token = await ssoRepo.createScimToken({
        tenantId: tenant.id,
        name: 'Directory',
        tokenHash: hash,
        tokenPrefix: 'fixture',
        allowedIps: [],
      });
      id = token.id;
      assert.equal((await ssoRepo.listScimTokens(tenant.id))[0]?.id, id);
      assert.equal((await ssoRepo.findScimTokenByHash(hash))?.id, id);
      await ssoRepo.updateScimTokenLastUsed(id, '127.0.0.1');
      assert.equal((await ssoRepo.findScimTokenById(tenant.id, id))?.lastUsedIp, '127.0.0.1');
      const replacementHash = randomUUID();
      await ssoRepo.rotateScimToken(tenant.id, id, replacementHash, 'rotated', null);
      assert.equal(await ssoRepo.findScimTokenByHash(hash), null);
      assert.equal((await ssoRepo.findScimTokenByHash(replacementHash))?.status, 'ACTIVE');
      await ssoRepo.revokeScimToken(tenant.id, id);
      assert.equal((await ssoRepo.findScimTokenByHash(replacementHash))?.status, 'REVOKED');
      await assert.rejects(ssoRepo.listScimTokens(randomUUID()), /Cross-tenant/);
    },
  );
  // Simulate a rerun after a batch has already been copied. Revoked rows stay revoked.
  assert.equal(await backfillScimTokens(tenant.id, db), 0);
  assert.equal(await backfillScimTokens(tenant.id, db), 0);
  assert.equal((await ssoRepo.findScimTokenById(tenant.id, id))?.status, 'REVOKED');
});
