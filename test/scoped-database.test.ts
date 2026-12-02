import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { addresses, tenants } from '@/db/schema';
import { runWithTenantDb, tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';

let tenantA: string;
let tenantB: string;
let addressA: string;
before(async () => {
  const workspaces = await db
    .insert(tenants)
    .values([
      { name: 'Scoped A', slug: `scoped-a-${randomUUID()}` },
      { name: 'Scoped B', slug: `scoped-b-${randomUUID()}` },
    ])
    .returning();
  assert.ok(workspaces[0] && workspaces[1]);
  tenantA = workspaces[0].id;
  tenantB = workspaces[1].id;
  const rows = await db
    .insert(addresses)
    .values([
      { tenantId: tenantA, ownerType: 'TENANT', ownerId: tenantA, line1: 'A' },
      { tenantId: tenantB, ownerType: 'TENANT', ownerId: tenantB, line1: 'B' },
    ])
    .returning();
  assert.ok(rows[0]);
  addressA = rows[0].id;
});
after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

const scoped = <T>(callback: () => T) =>
  runWithTenantDb({ tenantId: tenantA, db, enforceRls: true }, callback);

test('lazy selects, raw statements and prepared execution all enforce the tenant', async () => {
  await scoped(async () => {
    const query = tenantDb().select().from(addresses);
    assert.ok(query.toSQL().sql.includes('Address'));
    assert.deepEqual(
      (await query).map((row) => row.id),
      [addressA],
    );
    const prepared = tenantDb().select().from(addresses).prepare('scoped_address');
    assert.deepEqual(
      (await prepared.execute()).map((row) => row.id),
      [addressA],
    );
    const rows = await tenantDb().execute(sql`SELECT "id" FROM "Address"`);
    assert.deepEqual(
      rows.map((row) => row.id),
      [addressA],
    );
    const ids = tenantDb().select({ id: addresses.id }).from(addresses);
    const nested = await tenantDb().select().from(addresses).where(inArray(addresses.id, ids));
    assert.deepEqual(
      nested.map((row) => row.id),
      [addressA],
    );
    const aliased = tenantDb().select({ id: addresses.id }).from(addresses).as('owned_addresses');
    assert.deepEqual(
      (await tenantDb().select().from(aliased)).map((row) => row.id),
      [addressA],
    );
  });
});

test('explicit transactions preserve read-only configuration', async () => {
  await scoped(async () => {
    await assert.rejects(
      tenantDb().transaction(
        async (tx) => {
          await tx.update(addresses).set({ line1: 'Forbidden' }).where(eq(addresses.id, addressA));
        },
        { accessMode: 'read only' },
      ),
      (error: unknown) =>
        error instanceof Error &&
        error.cause instanceof Error &&
        /read-only transaction/.test(error.cause.message),
    );
  });
});

test('writes commit before resolving and multi-statement failures roll back', async () => {
  await scoped(async () => {
    await tenantDb()
      .update(addresses)
      .set({ line1: 'Committed' })
      .where(eq(addresses.id, addressA));
    assert.equal(
      (await db.select().from(addresses).where(eq(addresses.id, addressA)))[0]?.line1,
      'Committed',
    );
    await assert.rejects(
      tenantDb().transaction(async () => {
        await tenantDb()
          .update(addresses)
          .set({ line1: 'Rolled back' })
          .where(eq(addresses.id, addressA));
        await withTenantTransaction(tenantA, async (tx) =>
          tx.update(addresses).set({ line2: 'Rollback' }).where(eq(addresses.id, addressA)),
        );
        throw new Error('Service failed');
      }),
      /Service failed/,
    );
    const row = (await tenantDb().select().from(addresses).where(eq(addresses.id, addressA)))[0];
    assert.equal(row?.line1, 'Committed');
    assert.notEqual(row?.line2, 'Rollback');
    await assert.rejects(
      withTenantTransaction(tenantB, async () => undefined),
      /Cannot change tenants/,
    );
  });
});

test('waiting HTTP work does not reserve database connections', async () => {
  let ready = 0;
  let release: () => void = () => undefined;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests = Array.from({ length: 20 }, () =>
    scoped(async () => {
      await tenantDb().select().from(addresses);
      ready++;
      await barrier;
    }),
  );
  try {
    // A request-long transaction deadlocks here once the ten-slot pool fills.
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        clearInterval(poll);
        reject(new Error('Pool starvation'));
      }, 10000);
      const poll = setInterval(() => {
        if (ready === 20) {
          clearTimeout(timeout);
          clearInterval(poll);
          resolve();
        }
      }, 10);
    });
  } finally {
    release();
    await Promise.all(requests);
  }
  const result = await db.execute(
    sql`SELECT NULLIF(current_setting('app.tenant_id', true), '') AS tenant`,
  );
  assert.equal(result[0]?.tenant, null);
});
