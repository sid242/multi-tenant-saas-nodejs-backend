import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients, redis } from '@/config/redis';
import {
  departments,
  featureFlags,
  leads,
  shifts,
  tenantMembers,
  tenants,
  userGroups,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { computeAuditChainAnchor, computeAuditRowHash } from '@/modules/audit/audit.crypto';
import * as ffService from '@/modules/feature-flags/feature-flags.service';
import * as geoService from '@/modules/geo/geo.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];
const createdFlagKeys: string[] = [];

after(async () => {
  for (const key of createdFlagKeys) {
    await db
      .delete(featureFlags)
      .where(eq(featureFlags.key, key))
      .catch(() => {});
  }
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

test('Task R9: unauthenticated feature-flag evaluation exposes only public-tagged flags', async () => {
  const pubKey = `pub-flag-${randomUUID().slice(0, 8)}`;
  const privKey = `priv-flag-${randomUUID().slice(0, 8)}`;
  createdFlagKeys.push(pubKey, privKey);

  await ffService.createFlag({
    key: pubKey,
    name: 'Public Flag',
    type: 'BOOLEAN',
    defaultValue: true,
    tags: ['public'],
  });
  await ffService.createFlag({
    key: privKey,
    name: 'Internal Flag',
    type: 'BOOLEAN',
    defaultValue: true,
    tags: ['internal'],
  });

  // Unauthenticated caller sees public flag, gets false for private flag
  const pubResult = await ffService.evaluate(pubKey, {}, { publicOnly: true });
  const privResult = await ffService.evaluate(privKey, {}, { publicOnly: true });
  assert.equal(pubResult, true);
  assert.equal(privResult, false);

  const allPublic = await ffService.evaluateAll({}, { publicOnly: true });
  assert.equal(allPublic[pubKey], true);
  assert.equal(Object.hasOwn(allPublic, privKey), false);

  // Authenticated caller can evaluate internal flag
  const authResult = await ffService.evaluate(privKey, {}, { publicOnly: false });
  assert.equal(authResult, true);
});

test('Task H5: audit row HMAC mode and signed chain anchor', () => {
  const prevSecret = process.env.AUDIT_HMAC_SECRET;
  try {
    process.env.AUDIT_HMAC_SECRET = 'test-audit-hmac-secret-at-least-32-chars!!';
    const hash = computeAuditRowHash(null, {
      tenantId: '00000000-0000-4000-8000-000000000001',
      action: 'SECURITY.TEST',
      createdAt: '2026-12-04T00:00:00.000Z',
    });
    assert.equal(hash.length, 64);

    const anchor1 = computeAuditChainAnchor('t1', hash, 'secret-a');
    const anchor2 = computeAuditChainAnchor('t1', hash, 'secret-b');
    assert.equal(anchor1.length, 64);
    assert.notEqual(anchor1, anchor2);
  } finally {
    if (prevSecret === undefined) {
      delete process.env.AUDIT_HMAC_SECRET;
    } else {
      process.env.AUDIT_HMAC_SECRET = prevSecret;
    }
  }
});

test('Task I5: geo getChildren skips Redis caching for <3 char queries', async () => {
  const keyShort = 'geo:children:999999:3:ab';
  await redis.del(keyShort);
  await geoService.getChildren(999999, 3, 'ab').catch(() => []);
  const cached = await redis.get(keyShort);
  assert.equal(cached, null);
});

test('Task R7: cross-module tenant isolation matrix blocks tenant B reads of tenant A rows', async () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const memberA = randomUUID();
  createdTenantIds.push(tenantA, tenantB);
  createdUserIds.push(userA);

  await db.insert(tenants).values([
    { id: tenantA, name: 'Iso A', slug: `iso-a-${tenantA.slice(0, 6)}` },
    { id: tenantB, name: 'Iso B', slug: `iso-b-${tenantB.slice(0, 6)}` },
  ]);
  await db.insert(users).values({
    id: userA,
    email: `iso-a-${userA.slice(0, 6)}@example.com`,
    firstName: 'Iso',
    lastName: 'A',
  });

  await withTenantTransaction(tenantA, async (tx) => {
    await tx.insert(tenantMembers).values({ id: memberA, tenantId: tenantA, userId: userA });
    await tx.insert(departments).values({ tenantId: tenantA, name: 'Dept A' });
    await tx.insert(shifts).values({
      tenantId: tenantA,
      name: 'Shift A',
      startTime: '09:00',
      endTime: '18:00',
    });
    await tx.insert(userGroups).values({ tenantId: tenantA, name: 'Group A', slug: 'group-a' });
    await tx.insert(leads).values({ tenantId: tenantA, name: 'Lead A', email: 'la@example.com' });
  });

  // Under tenant B RLS transaction, zero tenant A records are visible across any module
  await withTenantTransaction(tenantB, async (tx) => {
    assert.equal(
      (await tx.select().from(tenantMembers).where(eq(tenantMembers.tenantId, tenantA))).length,
      0,
    );
    assert.equal(
      (await tx.select().from(departments).where(eq(departments.tenantId, tenantA))).length,
      0,
    );
    assert.equal((await tx.select().from(shifts).where(eq(shifts.tenantId, tenantA))).length, 0);
    assert.equal(
      (await tx.select().from(userGroups).where(eq(userGroups.tenantId, tenantA))).length,
      0,
    );
    assert.equal((await tx.select().from(leads).where(eq(leads.tenantId, tenantA))).length, 0);
  });
});
