import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { addresses, leads, tenantMembers, tenants, users } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { addressRepo } from '@/modules/addresses/addresses.repository';
import { leadsRepo } from '@/modules/leads/leads.repository';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];

after(async () => {
  for (const tenantId of createdTenantIds) {
    await db
      .delete(tenants)
      .where(eq(tenants.id, tenantId))
      .catch(() => {});
  }
  for (const userId of createdUserIds) {
    await db
      .delete(users)
      .where(eq(users.id, userId))
      .catch(() => {});
  }
  await closeQueues();
  await closeSocketEmitter();
  await closeRedisClients();
  await closeDb();
});

test('J1: session timezone is UTC and zero naive timestamp columns remain in public schema', async () => {
  const tzRows = await db.execute(sql`SHOW TIME ZONE`);
  const tz = (tzRows[0] as Record<string, unknown> | undefined)?.TimeZone;
  assert.equal(tz, 'UTC');

  const naiveRows = await db.execute(sql`
    SELECT count(*)::int AS cnt
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND data_type = 'timestamp without time zone'
  `);
  const naiveCount = Number((naiveRows[0] as Record<string, unknown> | undefined)?.cnt ?? -1);
  assert.equal(naiveCount, 0);
});

test('L1/J5/I4: Lead member actor FKs, Address userId/memberId cascade & LocalityKind, and Tenant CHECKs enforce invariants', async () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  createdTenantIds.push(tenantA, tenantB);
  createdUserIds.push(userA, userB);

  await assert.rejects(
    () =>
      db.insert(tenants).values({
        id: randomUUID(),
        name: 'Invalid Mode',
        slug: `bad-mode-${randomUUID().slice(0, 8)}`,
        databaseMode: 'invalid_mode',
      }),
    (err: { cause?: { message?: string }; message?: string }) =>
      /Tenant_databaseMode_check/i.test(String(err?.cause?.message ?? err?.message)),
  );

  await db.insert(tenants).values([
    {
      id: tenantA,
      name: `Wave2 A ${tenantA.slice(0, 6)}`,
      slug: `w2-a-${tenantA.slice(0, 8)}`,
      status: 'ACTIVE',
      databaseMode: 'shared',
    },
    {
      id: tenantB,
      name: `Wave2 B ${tenantB.slice(0, 6)}`,
      slug: `w2-b-${tenantB.slice(0, 8)}`,
      status: 'ACTIVE',
      databaseMode: 'shared',
    },
  ]);

  await db.insert(users).values([
    {
      id: userA,
      email: `w2-a-${userA}@example.com`,
      firstName: 'W2',
      lastName: 'A',
      status: 'ACTIVE',
    },
    {
      id: userB,
      email: `w2-b-${userB}@example.com`,
      firstName: 'W2',
      lastName: 'B',
      status: 'ACTIVE',
    },
  ]);

  let memberAId = '';
  let memberBId = '';

  await withTenantTransaction(tenantA, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId: tenantA, userId: userA, status: 'ACTIVE' })
      .returning();
    memberAId = m!.id;
  });

  await withTenantTransaction(tenantB, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId: tenantB, userId: userB, status: 'ACTIVE' })
      .returning();
    memberBId = m!.id;
  });

  await withTenantTransaction(tenantA, async (tx) => {
    // Dual-write createdByMemberId / updatedByMemberId on Lead
    const createdLead = await leadsRepo.createLead(
      tenantA,
      {
        name: 'Wave2 Lead',
        email: 'lead@w2.local',
        status: 'new',
        value: 100,
        isConfidential: false,
      },
      userA,
      tx as unknown as typeof db,
    );
    assert.equal(createdLead.createdBy, userA);
    assert.equal(createdLead.createdByMemberId, memberAId);
    assert.equal(createdLead.updatedByMemberId, memberAId);

    // Address dual-writes memberId & enforces LocalityKind enum
    const addr = await addressRepo.createAddress(
      {
        ownerType: 'MEMBER',
        ownerId: memberAId,
        tenantId: tenantA,
        type: 'OTHER',
        line1: '123 Wave2 Ave',
        countryCode: 'IN',
        localityKind: 'CITY',
      },
      tx,
    );
    assert.equal(addr.memberId, memberAId);
    assert.equal(addr.localityKind, 'CITY');

    // Deleting TenantMember cascades to Address
    await tx.delete(tenantMembers).where(eq(tenantMembers.id, memberAId));
    const remaining = await tx.select().from(addresses).where(eq(addresses.id, addr.id));
    assert.equal(remaining.length, 0);
  });

  // Cross-tenant member ID must fail composite FK (separate tx so failure doesn't abort sibling assertions)
  await assert.rejects(
    () =>
      withTenantTransaction(tenantA, (tx) =>
        tx.insert(leads).values({
          tenantId: tenantA,
          name: 'Cross Tenant Actor',
          email: 'x@w2.local',
          status: 'new',
          createdByMemberId: memberBId,
        }),
      ),
    (err: { cause?: { message?: string }; message?: string }) =>
      /Lead_tenantId_createdByMemberId_fk/i.test(String(err?.cause?.message ?? err?.message)),
  );

  await assert.rejects(
    () =>
      withTenantTransaction(tenantA, (tx) =>
        tx.execute(
          sql`INSERT INTO "Address" ("ownerType", "ownerId", "tenantId", "type", "line1", "localityKind") VALUES ('MEMBER', ${memberAId}::uuid, ${tenantA}::uuid, 'OTHER', 'Bad', 'PLANET')`,
        ),
      ),
    (err: { cause?: { message?: string }; message?: string }) =>
      /LocalityKind/i.test(String(err?.cause?.message ?? err?.message)),
  );
});
