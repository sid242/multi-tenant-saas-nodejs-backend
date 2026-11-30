import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { addresses, tenants, users } from '@/db/schema';
import { withTenantTransaction, withUserTransaction } from '@/db/tenancy/rls';
import * as service from '@/modules/addresses/addresses.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

let userA: string;
let userB: string;
let tenant: string;
let addressA: string;
let addressB: string;
before(async () => {
  const [a, b] = await db
    .insert(users)
    .values([
      { email: `address-a-${randomUUID()}@example.org`, firstName: 'A', lastName: 'User' },
      { email: `address-b-${randomUUID()}@example.org`, firstName: 'B', lastName: 'User' },
    ])
    .returning();
  assert.ok(a && b);
  userA = a.id;
  userB = b.id;
  const [workspace] = await db
    .insert(tenants)
    .values({ name: 'Address RLS', slug: `address-rls-${randomUUID()}` })
    .returning();
  assert.ok(workspace);
  tenant = workspace.id;
  const [first, second] = await db
    .insert(addresses)
    .values([
      { ownerType: 'USER', ownerId: userA, tenantId: null, line1: 'Private A' },
      { ownerType: 'USER', ownerId: userB, tenantId: null, line1: 'Private B' },
    ])
    .returning();
  assert.ok(first && second);
  addressA = first.id;
  addressB = second.id;
});
after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
});

test('strict RLS permits only the authenticated personal address owner, even without query filters', async () => {
  const own = await withUserTransaction(userA, async (tx) => tx.select().from(addresses));
  assert.deepEqual(
    own.map((row) => row.id),
    [addressA],
  );
  await assert.rejects(
    withUserTransaction(userA, async (tx) =>
      tx
        .insert(addresses)
        .values({ ownerType: 'USER', ownerId: userB, tenantId: null, line1: 'Forged' }),
    ),
    (error: unknown) =>
      error instanceof Error &&
      error.cause instanceof Error &&
      /row-level security/.test(error.cause.message),
  );
  const workspaceRows = await withTenantTransaction(tenant, async (tx) =>
    tx.select().from(addresses),
  );
  assert.equal(
    workspaceRows.some((row: { id: string }) => row.id === addressA || row.id === addressB),
    false,
  );
});

test('personal address service works with strict RLS and denies another user ID', async () => {
  const mine = { ownerType: 'USER' as const, ownerId: userA, tenantId: null };
  assert.equal((await service.getAddressById(addressA, mine)).line1, 'Private A');
  await assert.rejects(service.getAddressById(addressB, mine), /Address not found/);
  await service.deleteAddress(addressA, mine, userA);
  await assert.rejects(service.getAddressById(addressA, mine), /Address not found/);
});
