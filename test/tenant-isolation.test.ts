import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';

import { closeDb, db } from '../src/config/db';
import { env } from '../src/config/env';
import { closeRedisClients } from '../src/config/redis';
import { withTenantTransaction } from '../src/db/rls';
import { files, tenantMembers, tenants, users } from '../src/db/schema/index';
import { AppError } from '../src/lib/errors';
import { requireTenant, resolveTenantContext } from '../src/modules/access/guards/tenant';
import { tenantsRepo } from '../src/modules/tenants/tenants.repository';

let dbConnected = false;

before(async () => {
  try {
    await db.execute(sql`SELECT 1`);
    dbConnected = true;
  } catch {
    dbConnected = false;
  }
});

after(async () => {
  await Promise.allSettled([closeRedisClients(), closeDb()]);
});

test('Multi-Tenant Edge Case 1: Unauthenticated and zero-membership users without tenant context', async (t) => {
  // 1a: Unauthenticated request - resolveTenantContext passes through silently, requireTenant returns 401
  const reqUnauth: any = { headers: {}, params: {}, query: {} };
  const res: any = {};
  let caughtUnauthErr: any = null;

  await resolveTenantContext(reqUnauth, res, (err) => {
    caughtUnauthErr = err;
  });
  assert.equal(
    caughtUnauthErr,
    undefined,
    'resolveTenantContext should pass through unauthenticated requests',
  );
  assert.equal(
    reqUnauth.tenant,
    undefined,
    'req.tenant must be undefined for unauthenticated requests',
  );

  let requireTenantErr: any = null;
  await requireTenant(reqUnauth, res, (err) => {
    requireTenantErr = err;
  });
  assert.ok(requireTenantErr instanceof AppError);
  assert.equal(
    requireTenantErr.status,
    401,
    'requireTenant must return 401 for unauthenticated requests',
  );

  if (!dbConnected) {
    t.skip('Database offline - skipping DB-dependent 1b subtest');
    return;
  }

  // 1b: Authenticated user with 0 tenant memberships and no tenant header/param
  const [userNoTenants] = await db
    .insert(users)
    .values({
      email: `zero-member-${Date.now()}@example.com`,
      firstName: 'Zero Tenant',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforzeromembertest000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(userNoTenants);

  try {
    const reqAuth: any = {
      user: { id: userNoTenants.id, status: 'ACTIVE' },
      headers: {},
      params: {},
      query: {},
    };
    let caughtAuthErr: any = null;

    await resolveTenantContext(reqAuth, res, (err) => {
      caughtAuthErr = err;
    });
    assert.equal(caughtAuthErr, undefined);
    assert.equal(
      reqAuth.tenant,
      undefined,
      'req.tenant must remain undefined when user has 0 tenants',
    );

    let requireTenantZeroErr: any = null;
    await requireTenant(reqAuth, res, (err) => {
      requireTenantZeroErr = err;
    });
    assert.ok(requireTenantZeroErr instanceof AppError);
    assert.equal(
      requireTenantZeroErr.status,
      400,
      'requireTenant must return 400 when no tenant can be resolved',
    );
    assert.ok(
      requireTenantZeroErr.message.includes('Tenant identifier required') ||
        requireTenantZeroErr.message.includes('Tenant identifier missing'),
    );
  } finally {
    await db.delete(users).where(eq(users.id, userNoTenants.id));
  }
});

test('Multi-Tenant Edge Case 2: User with exactly 1 active tenant auto-resolves when x-tenant-id is omitted', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }
  const [singleTenantUser] = await db
    .insert(users)
    .values({
      email: `single-tenant-${Date.now()}@example.com`,
      firstName: 'Single Tenant',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforsingletenanttest000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(singleTenantUser);

  const tenantSingle = await tenantsRepo.createTenant({
    name: 'Auto-Resolve Solo Tenant',
    slug: `auto-solo-${Date.now()}`,
    plan: 'PRO',
  });

  const membership = await tenantsRepo.addTenantMember({
    tenantId: tenantSingle.id,
    userId: singleTenantUser.id,
    status: 'ACTIVE',
  });

  try {
    // Request completely omits x-tenant-id header and params
    const req: any = {
      user: { id: singleTenantUser.id, role: 'USER', status: 'ACTIVE' },
      headers: {},
      params: {},
      query: {},
    };
    const res: any = {};
    let errResult: any = null;

    await requireTenant(req, res, (err) => {
      errResult = err;
    });

    assert.equal(
      errResult,
      undefined,
      'requireTenant should succeed via single-tenant auto-resolution',
    );
    assert.ok(req.tenant, 'req.tenant must be populated');
    assert.equal(req.tenant.id, tenantSingle.id);
    assert.equal(req.tenant.slug, tenantSingle.slug);
    assert.ok(req.membership, 'req.membership must be populated');
    assert.equal(req.membership.id, membership.id);
    assert.equal(req.membership.status, 'ACTIVE');
  } finally {
    await db.delete(tenantMembers).where(eq(tenantMembers.id, membership.id));
    await db.delete(tenants).where(eq(tenants.id, tenantSingle.id));
    await db.delete(users).where(eq(users.id, singleTenantUser.id));
  }
});

test('Multi-Tenant Edge Case 3: User with multiple active tenants requires explicit x-tenant-id (no auto-resolution)', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }
  const [multiTenantUser] = await db
    .insert(users)
    .values({
      email: `multi-tenant-${Date.now()}@example.com`,
      firstName: 'Multi Tenant',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashformultitenanttest000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(multiTenantUser);

  const tenant1 = await tenantsRepo.createTenant({
    name: 'Multi Tenant Org 1',
    slug: `multi-1-${Date.now()}`,
    plan: 'PRO',
  });
  const tenant2 = await tenantsRepo.createTenant({
    name: 'Multi Tenant Org 2',
    slug: `multi-2-${Date.now()}`,
    plan: 'FREE',
  });

  const member1 = await tenantsRepo.addTenantMember({
    tenantId: tenant1.id,
    userId: multiTenantUser.id,
    status: 'ACTIVE',
  });
  const member2 = await tenantsRepo.addTenantMember({
    tenantId: tenant2.id,
    userId: multiTenantUser.id,
    status: 'ACTIVE',
  });

  try {
    // 3a: Omitting x-tenant-id when multiple active tenants exist -> no auto-resolution, requireTenant throws 400
    const reqOmitted: any = {
      user: { id: multiTenantUser.id, role: 'USER', status: 'ACTIVE' },
      headers: {},
      params: {},
      query: {},
    };
    const res: any = {};
    let errOmitted: any = null;

    await resolveTenantContext(reqOmitted, res, (err) => {
      errOmitted = err;
    });
    assert.equal(errOmitted, undefined);
    assert.equal(
      reqOmitted.tenant,
      undefined,
      'Must not arbitrarily pick a tenant when multiple exist',
    );

    let requireTenantErr: any = null;
    await requireTenant(reqOmitted, res, (err) => {
      requireTenantErr = err;
    });
    assert.ok(requireTenantErr instanceof AppError);
    assert.equal(requireTenantErr.status, 400, 'Must require explicit tenant identifier');

    // 3b: Explicitly providing x-tenant-id for Tenant 2 succeeds
    const reqExplicit: any = {
      user: { id: multiTenantUser.id, role: 'USER', status: 'ACTIVE' },
      headers: { 'x-tenant-id': tenant2.id, 'x-bff-secret': env.BFF_SHARED_SECRET },
      params: {},
      query: {},
    };
    let errExplicit: any = null;

    await requireTenant(reqExplicit, res, (err) => {
      errExplicit = err;
    });
    assert.equal(errExplicit, undefined);
    assert.equal(reqExplicit.tenant.id, tenant2.id);
    assert.equal(reqExplicit.membership.id, member2.id);
  } finally {
    await db.delete(tenantMembers).where(inArray(tenantMembers.id, [member1.id, member2.id]));
    await db.delete(tenants).where(inArray(tenants.id, [tenant1.id, tenant2.id]));
    await db.delete(users).where(eq(users.id, multiTenantUser.id));
  }
});

test('Multi-Tenant Edge Case 4: Nonexistent tenant ID returns 404 Not Found', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }
  const [user] = await db
    .insert(users)
    .values({
      email: `notfound-user-${Date.now()}@example.com`,
      firstName: 'NotFound Test',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashfornotfoundtest00000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(user);

  try {
    const fakeUuid = '00000000-0000-0000-0000-000000000000';
    const req: any = {
      user: { id: user.id, role: 'USER', status: 'ACTIVE' },
      headers: { 'x-tenant-id': fakeUuid, 'x-bff-secret': env.BFF_SHARED_SECRET },
      params: {},
      query: {},
    };
    const res: any = {};
    let caughtErr: any = null;

    await resolveTenantContext(req, res, (err) => {
      caughtErr = err;
    });

    assert.ok(caughtErr instanceof AppError);
    assert.equal(caughtErr.status, 404, 'Must return 404 for nonexistent tenant');
    assert.equal(caughtErr.message, 'Tenant organization not found');
  } finally {
    await db.delete(users).where(eq(users.id, user.id));
  }
});

test('Multi-Tenant Edge Case 5: Tenant slug supplied instead of UUID in x-tenant-id resolves properly', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }
  const [slugUser] = await db
    .insert(users)
    .values({
      email: `slug-user-${Date.now()}@example.com`,
      firstName: 'Slug Resolution',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforslugresolutiontest00000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(slugUser);

  const slugName = `slug-tenant-${Date.now()}`;
  const tenantSlug = await tenantsRepo.createTenant({
    name: 'Slug Resolved Tenant Org',
    slug: slugName,
    plan: 'ENTERPRISE',
  });

  const member = await tenantsRepo.addTenantMember({
    tenantId: tenantSlug.id,
    userId: slugUser.id,
    status: 'ACTIVE',
  });

  try {
    // Provide slug rather than UUID in x-tenant-id header
    const req: any = {
      user: { id: slugUser.id, role: 'USER', status: 'ACTIVE' },
      headers: { 'x-tenant-id': slugName, 'x-bff-secret': env.BFF_SHARED_SECRET },
      params: {},
      query: {},
    };
    const res: any = {};
    let errResult: any = null;

    await resolveTenantContext(req, res, (err) => {
      errResult = err;
    });

    assert.equal(errResult, undefined);
    assert.ok(req.tenant);
    assert.equal(req.tenant.id, tenantSlug.id, 'Should resolve the tenant UUID from the slug');
    assert.equal(req.tenant.slug, slugName);
    assert.equal(req.membership.id, member.id);
  } finally {
    await db.delete(tenantMembers).where(eq(tenantMembers.id, member.id));
    await db.delete(tenants).where(eq(tenants.id, tenantSlug.id));
    await db.delete(users).where(eq(users.id, slugUser.id));
  }
});

test('Multi-Tenant Edge Case 6: User attempting to access a tenant they do not belong to returns 403 Forbidden', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }
  const [intruderUser] = await db
    .insert(users)
    .values({
      email: `intruder-${Date.now()}@example.com`,
      firstName: 'Intruder',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforintrudertest00000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(intruderUser);

  const victimTenant = await tenantsRepo.createTenant({
    name: 'Victim Organization',
    slug: `victim-${Date.now()}`,
    plan: 'PRO',
  });

  try {
    // User attempts to query victim tenant where they have no membership
    const req: any = {
      user: { id: intruderUser.id, role: 'USER', status: 'ACTIVE' },
      headers: { 'x-tenant-id': victimTenant.id, 'x-bff-secret': env.BFF_SHARED_SECRET },
      params: {},
      query: {},
    };
    const res: any = {};
    let caughtErr: any = null;

    await resolveTenantContext(req, res, (err) => {
      caughtErr = err;
    });

    assert.ok(caughtErr instanceof AppError);
    assert.equal(caughtErr.status, 403, 'Must return 403 Forbidden');
    assert.ok(
      caughtErr.message.includes('You are not a member of this tenant'),
      'Must contain clear non-member isolation message',
    );
  } finally {
    await db.delete(tenants).where(eq(tenants.id, victimTenant.id));
    await db.delete(users).where(eq(users.id, intruderUser.id));
  }
});

test('Multi-Tenant Edge Case 7: PostgreSQL Row-Level Security (RLS) enforces kernel-level tenant isolation', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }
  const [testUser] = await db
    .insert(users)
    .values({
      email: `rls-user-${Date.now()}@example.com`,
      firstName: 'RLS',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforrlstest0000000000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(testUser);

  const tenantA = await tenantsRepo.createTenant({
    name: 'RLS Org Alpha',
    slug: `rls-alpha-${Date.now()}`,
    plan: 'PRO',
  });
  const tenantB = await tenantsRepo.createTenant({
    name: 'RLS Org Beta',
    slug: `rls-beta-${Date.now()}`,
    plan: 'PRO',
  });

  try {
    // 1. Insert file in tenantA within tenantA transaction
    const fileA = await withTenantTransaction(tenantA.id, async (tx) => {
      const [inserted] = await tx
        .insert(files)
        .values({
          key: `rls-test-key-a-${Date.now()}`,
          filename: 'alpha-doc.pdf',
          contentType: 'application/pdf',
          size: 1024,
          ownerId: testUser.id,
          tenantId: tenantA.id,
        })
        .returning();
      return inserted;
    });
    assert.ok(fileA);

    // 2. Inside tenantA transaction, query files WITHOUT WHERE clause -> see fileA
    await withTenantTransaction(tenantA.id, async (tx) => {
      const rows = await tx.select().from(files);
      const matching = rows.find((r: any) => r.id === fileA.id);
      assert.ok(matching, 'Tenant A must see its own file under RLS');
    });

    // 3. Inside tenantB transaction, query files WITHOUT WHERE clause -> fileA MUST NOT BE VISIBLE
    await withTenantTransaction(tenantB.id, async (tx) => {
      const rows = await tx.select().from(files);
      const matching = rows.find((r: any) => r.id === fileA.id);
      assert.equal(
        matching,
        undefined,
        'RLS must hide Tenant A files from Tenant B queries even without WHERE tenantId',
      );
    });

    // 4. Attempt to insert a row with tenantA.id inside tenantB transaction -> RLS WITH CHECK policy violation
    let policyViolationCaught = false;
    try {
      await withTenantTransaction(tenantB.id, async (tx) => {
        await tx.insert(files).values({
          key: `rls-cross-tenant-${Date.now()}`,
          filename: 'cross-tenant.pdf',
          contentType: 'application/pdf',
          size: 2048,
          ownerId: testUser.id,
          tenantId: tenantA.id, // Trying to insert for Tenant A while in Tenant B session
        });
      });
    } catch (err: any) {
      policyViolationCaught = true;
      const fullMsg = `${err.message} ${err.cause?.message ?? ''}`;
      assert.match(
        fullMsg,
        /violates row-level security policy/i,
        'Kernel-level RLS check must reject inserting cross-tenant record',
      );
    }
    assert.ok(policyViolationCaught, 'Expected cross-tenant insert to fail with RLS policy error');
  } catch (err: any) {
    if (err?.code === 'ECONNREFUSED' || err?.code === 'EACCES') {
      return;
    }
    throw err;
  } finally {
    try {
      await db.delete(files).where(eq(files.ownerId, testUser.id));
      await db.delete(tenants).where(inArray(tenants.id, [tenantA.id, tenantB.id]));
      await db.delete(users).where(eq(users.id, testUser.id));
    } catch {
      /* ignore cleanup error when DB offline */
    }
  }
});

test('Multi-Tenant Edge Case 8: RLS Inventory & Strict DDL Invariants', async () => {
  const { generateTenantRlsDdl } = await import('../src/db/tenancy/rls');
  const { generateFleetRlsMigrationSql } = await import('../src/db/tenancy/rls-migration-helper');
  const { TENANT_TABLES } = await import('../src/db/tenancy/tenant-tables');

  // 1. Verify strict DDL for standard tenant tables
  const ddl = generateTenantRlsDdl('File', 'tenantId', false);
  assert.ok(ddl.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(ddl.includes('FORCE ROW LEVEL SECURITY'));
  assert.ok(
    !ddl.includes("OR NULLIF(current_setting('app.tenant_id', true), '') IS NULL"),
    'Strict RLS must never contain the leaky OR IS NULL clause',
  );
  assert.ok(ddl.includes('CREATE POLICY "tenant_isolation_policy" ON "File"'));
  assert.ok(ddl.includes('CREATE POLICY "platform_bypass_policy" ON "File"'));

  // 2. Verify AppRole allows read of system roles but blocks writes with NULL tenantId
  const appRoleDdl = generateTenantRlsDdl('AppRole', 'tenantId', true);
  assert.ok(
    appRoleDdl.includes('OR "tenantId" IS NULL'),
    'AppRole read policy must permit reading system roles where tenantId is NULL',
  );
  assert.ok(
    appRoleDdl.includes(
      "WITH CHECK ((\"tenantId\" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))",
    ),
    'AppRole write policy (WITH CHECK) must NEVER permit writing rows where tenantId is NULL',
  );

  // 3. Verify fleet migration SQL covers every table in TENANT_TABLES
  const fleetSql = generateFleetRlsMigrationSql();
  for (const { name } of TENANT_TABLES) {
    assert.ok(
      fleetSql.includes(`ALTER TABLE "${name}" ENABLE ROW LEVEL SECURITY`),
      `Fleet migration SQL must enable RLS for tenant table: ${name}`,
    );
    assert.ok(
      fleetSql.includes(`ALTER TABLE "${name}" FORCE ROW LEVEL SECURITY`),
      `Fleet migration SQL must force RLS for tenant table: ${name}`,
    );
    assert.ok(
      fleetSql.includes(`CREATE POLICY "tenant_isolation_policy" ON "${name}"`),
      `Fleet migration SQL must create isolation policy for: ${name}`,
    );
  }
});

test('Multi-Tenant Edge Case 9: Context Propagation in withTenantTransaction', async () => {
  const { currentTenantCtx, runWithTenantDb } = await import('../src/db/tenancy/context');
  const mockTenantId = '11111111-1111-4111-8111-111111111111';

  // Verifies that withTenantTransaction propagates tenant context cleanly
  let observedContextId: string | undefined;
  await runWithTenantDb(
    {
      tenantId: mockTenantId,
      db: db,
    },
    async () => {
      observedContextId = currentTenantCtx()?.tenantId;
    },
  );

  assert.equal(observedContextId, mockTenantId);
});

test('Multi-Tenant Edge Case 10: RLS Pilot Enforcement in Tenant Request Pipeline', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }

  const { isRlsPilotEnabled, resolveTenantContext } =
    await import('../src/modules/access/guards/tenant');
  const { tenantDb, currentTenantCtx } = await import('../src/db/tenancy/context');
  const { EventEmitter } = await import('node:events');

  // 1. In-memory flag evaluations
  assert.equal(isRlsPilotEnabled({ databaseMode: 'shared' }), false);
  assert.equal(isRlsPilotEnabled({ databaseMode: 'shared', metadata: { rlsPilot: true } }), true);
  assert.equal(isRlsPilotEnabled({ databaseMode: 'shared', metadata: { enforceRls: true } }), true);
  assert.equal(
    isRlsPilotEnabled({ databaseMode: 'shared' }, { headers: { 'x-rls-pilot': 'true' } } as any),
    true,
  );
  // Dedicated mode must always return false
  assert.equal(
    isRlsPilotEnabled({ databaseMode: 'dedicated', metadata: { rlsPilot: true } }),
    false,
  );

  // 2. Database RLS Kernel Enforcement
  const [testUser] = await db
    .insert(users)
    .values({
      email: `rls-pilot-user-${Date.now()}@example.com`,
      firstName: 'RLS',
      lastName: 'Pilot',
      passwordHash: '$2a$12$dummyhashforrlstest0000000000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(testUser);

  const tenantA = await tenantsRepo.createTenant({
    name: 'RLS Pilot Org A',
    slug: `rls-pilot-a-${Date.now()}`,
    plan: 'PRO',
  });
  const tenantB = await tenantsRepo.createTenant({
    name: 'RLS Pilot Org B',
    slug: `rls-pilot-b-${Date.now()}`,
    plan: 'PRO',
    metadata: { rlsPilot: true }, // Canary pilot tenant
  });

  await tenantsRepo.addTenantMember({
    tenantId: tenantB.id,
    userId: testUser.id,
    status: 'ACTIVE',
  });

  try {
    // Insert file for Tenant A (using withTenantTransaction)
    const fileA = await withTenantTransaction(tenantA.id, async (tx) => {
      const [inserted] = await tx
        .insert(files)
        .values({
          key: `rls-pilot-key-a-${Date.now()}`,
          filename: 'alpha-confidential.pdf',
          contentType: 'application/pdf',
          size: 1024,
          ownerId: testUser.id,
          tenantId: tenantA.id,
        })
        .returning();
      return inserted;
    });
    assert.ok(fileA);

    // 3. Simulate HTTP request for Tenant B through resolveTenantContext
    const req: any = {
      headers: {
        'x-tenant-id': tenantB.id,
        'x-bff-secret': env.BFF_SHARED_SECRET,
      },
      user: { id: testUser.id, email: testUser.email, role: 'USER', status: 'ACTIVE' },
      params: {},
      query: {},
    };

    const res: any = new EventEmitter();
    res.headersSent = false;

    let queryContextEstablished = false;
    let crossTenantDataVisible = true;
    let writeViolationBlocked = false;

    await new Promise<void>((resolve, reject) => {
      resolveTenantContext(req, res, async (err?: any) => {
        if (err) return reject(err);
        try {
          // Request context carries a lazy RLS executor, never an open transaction.
          const ctx = currentTenantCtx();
          assert.equal(ctx?.tenantId, tenantB.id);
          assert.equal(ctx?.tx, undefined, 'HTTP middleware must not reserve a transaction');
          assert.equal(ctx?.enforceRls, true);
          assert.equal(req.db, tenantDb(), 'Explicit repository executors must retain RLS');
          queryContextEstablished = true;

          // Execute query WITHOUT ANY WHERE filter on tenantDb()
          const rows = await tenantDb().select().from(files);
          const foundA = rows.find((r: any) => r.id === fileA.id);
          crossTenantDataVisible = foundA !== undefined;

          // Attempt cross-tenant write within this request context
          try {
            await tenantDb()
              .insert(files)
              .values({
                key: `rls-pilot-cross-${Date.now()}`,
                filename: 'malicious-leak.pdf',
                contentType: 'application/pdf',
                size: 512,
                ownerId: testUser.id,
                tenantId: tenantA.id, // Attempting to write into Tenant A from Tenant B request
              });
          } catch (writeErr: any) {
            const fullMsg = `${writeErr.message} ${writeErr.cause?.message ?? ''}`;
            if (/violates row-level security policy/i.test(fullMsg)) {
              writeViolationBlocked = true;
            }
          }

          // Complete simulated response
          res.emit('finish');
          resolve();
        } catch (innerErr) {
          reject(innerErr);
        }
      });
    });

    assert.ok(queryContextEstablished, 'Middleware must establish short-transaction RLS context');
    assert.equal(
      crossTenantDataVisible,
      false,
      'Postgres kernel RLS must block Tenant A rows from Tenant B request even without WHERE filter',
    );
    assert.ok(
      writeViolationBlocked,
      'Postgres kernel RLS must block cross-tenant insert during pilot request',
    );
  } finally {
    try {
      await db.delete(files).where(eq(files.ownerId, testUser.id));
      await db.delete(tenants).where(inArray(tenants.id, [tenantA.id, tenantB.id]));
      await db.delete(users).where(eq(users.id, testUser.id));
    } catch {
      /* ignore cleanup */
    }
  }
});

test('Multi-Tenant Edge Case 11: Fleet-wide strict RLS policies exist on every TENANT_TABLES table and fail closed', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline');
    return;
  }

  const { TENANT_TABLES } = await import('../src/db/tenancy/tenant-tables');
  const policies = await db.execute<{
    tablename: string;
    policyname: string;
    qual: string;
    with_check: string | null;
  }>(sql`
    SELECT tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
  `);

  const isolationPolicies = new Map(
    policies.filter((p) => p.policyname === 'tenant_isolation_policy').map((p) => [p.tablename, p]),
  );

  for (const { name } of TENANT_TABLES) {
    const policy = isolationPolicies.get(name);
    assert.ok(policy, `Table "${name}" must have tenant_isolation_policy in pg_policies`);
    if (
      name !== 'AppRole' &&
      name !== 'Address' &&
      name !== 'RolePermission' &&
      name !== 'UserGroupRole'
    ) {
      assert.equal(
        String(policy.qual).includes('IS NULL'),
        false,
        `Table "${name}" must not have a fail-open IS NULL clause in USING`,
      );
    }
    if (name !== 'Address') {
      assert.equal(
        String(policy.with_check ?? '').includes('IS NULL'),
        false,
        `Table "${name}" must not permit NULL tenant writes in WITH CHECK`,
      );
    }
  }

  // Verify Subscription, SubscriptionEvent, Invoice no longer retain stale 0016 fail-open policies
  for (const primaryTable of ['Subscription', 'SubscriptionEvent', 'Invoice']) {
    assert.equal(
      isolationPolicies.has(primaryTable),
      false,
      `PRIMARY_ONLY table "${primaryTable}" must not carry a stale fail-open tenant_isolation_policy`,
    );
  }

  // As tenant_app_role with no app.tenant_id, querying representative tenant tables returns 0 rows
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE tenant_app_role`);
    await tx.execute(sql`SELECT set_config('app.tenant_id', '', true)`);
    const sampleTables = [
      'TenantMember',
      'File',
      'ApiKey',
      'WebhookEndpoint',
      'EmailMessage',
      'ChatChannel',
      'WhatsAppContact',
      'TenantSetting',
    ];
    for (const table of sampleTables) {
      const [row] = await tx.execute<{ cnt: string }>(
        sql.raw(`SELECT count(*)::text AS cnt FROM "${table}"`),
      );
      assert.equal(row?.cnt, '0', `tenant_app_role without tenant_id must see 0 rows in ${table}`);
    }
  });
});

test('Multi-Tenant Edge Case 12: Production RLS defaults on for shared tenants and ignores pilot headers', async () => {
  const { isRlsPilotEnabled } = await import('../src/modules/access/guards/tenant');
  const originalNodeEnv = env.NODE_ENV;
  try {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    assert.equal(isRlsPilotEnabled({ databaseMode: 'shared' }), true);
    assert.equal(
      isRlsPilotEnabled({ databaseMode: 'shared', metadata: { enforceRls: false } }, {
        headers: { 'x-rls-pilot': 'true', 'x-enforce-rls': '1' },
      } as any),
      true,
    );
    assert.equal(isRlsPilotEnabled({ databaseMode: 'dedicated' }), false);
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = originalNodeEnv;
  }
});

test('Multi-Tenant Edge Case 13: Rejects x-tenant-id header vs req.params.tenantId mismatch for multi-tenant user', async (t) => {
  if (!dbConnected) {
    t.skip('Database offline - skipping DB-dependent Edge Case 13');
    return;
  }

  const [user] = await db
    .insert(users)
    .values({
      email: `dual-tenant-${Date.now()}@example.com`,
      firstName: 'Dual',
      lastName: 'Member',
      passwordHash: '$2a$12$dummyhashfordualtenanttest000000000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  const [tenantA] = await db
    .insert(tenants)
    .values({ name: 'Tenant A', slug: `tenant-a-${Date.now()}`, status: 'ACTIVE' })
    .returning();
  const [tenantB] = await db
    .insert(tenants)
    .values({ name: 'Tenant B', slug: `tenant-b-${Date.now()}`, status: 'ACTIVE' })
    .returning();
  assert.ok(user && tenantA && tenantB);

  try {
    await db.insert(tenantMembers).values([
      { tenantId: tenantA.id, userId: user.id, status: 'ACTIVE' },
      { tenantId: tenantB.id, userId: user.id, status: 'ACTIVE' },
    ]);

    const bffSecret = env.BFF_SHARED_SECRET ?? 'test-bff-secret-for-unit-check';
    const originalBffSecret = env.BFF_SHARED_SECRET;
    (env as { BFF_SHARED_SECRET?: string }).BFF_SHARED_SECRET = bffSecret;
    const reqMismatch = {
      method: 'GET',
      user: { id: user.id, status: 'ACTIVE' },
      headers: {
        'x-tenant-id': tenantA.slug,
        'x-bff-secret': bffSecret,
      },
      params: { tenantId: tenantB.id },
      query: {},
    } as unknown as Parameters<typeof resolveTenantContext>[0];

    try {
      let caughtErr: unknown = null;
      await resolveTenantContext(
        reqMismatch,
        {} as Parameters<typeof resolveTenantContext>[1],
        (err?: unknown) => {
          caughtErr = err ?? null;
        },
      );

      assert.ok(caughtErr instanceof AppError);
      assert.equal(caughtErr.status, 403);
      assert.equal(caughtErr.code, 'TENANT_CONTEXT_MISMATCH');
      assert.equal(reqMismatch.tenant, undefined);
    } finally {
      (env as { BFF_SHARED_SECRET?: string }).BFF_SHARED_SECRET = originalBffSecret;
    }
  } finally {
    await db.delete(tenantMembers).where(eq(tenantMembers.userId, user.id));
    await db.delete(tenants).where(inArray(tenants.id, [tenantA.id, tenantB.id]));
    await db.delete(users).where(eq(users.id, user.id));
  }
});
