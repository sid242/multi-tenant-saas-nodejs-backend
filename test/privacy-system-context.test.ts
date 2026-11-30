import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { emailMessages, tenants } from '@/db/schema';
import { currentPlatformTransaction, platformDb } from '@/db/tenancy/context';
import { withPlatformTransaction, withTenantTransaction } from '@/db/tenancy/rls';
import { executeRetentionSweep } from '@/modules/privacy/privacy.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
});

test('platform units use an explicit role and restore their context after commit', async () => {
  assert.equal(currentPlatformTransaction(), undefined);
  await withPlatformTransaction(async (tx) => {
    assert.equal(platformDb(), tx);
    const rows = await tx.execute<{ current_user: string }>(sql`SELECT current_user`);
    assert.equal(rows[0]?.current_user, 'app_platform_role');
    await withPlatformTransaction(async (nested) => {
      assert.equal(nested, tx);
    });
  });
  assert.equal(currentPlatformTransaction(), undefined);
});

test('retention maintenance cleans expired rows from two tenants independently of caller tenant context', async () => {
  const [a, b] = await db
    .insert(tenants)
    .values([
      { name: 'Retention A', slug: `retention-a-${randomUUID()}` },
      { name: 'Retention B', slug: `retention-b-${randomUUID()}` },
    ])
    .returning();
  assert.ok(a && b);
  const rows = await db
    .insert(emailMessages)
    .values(
      [a, b].map((tenant) => ({
        tenantId: tenant.id,
        to: 'expired@example.org',
        subject: 'Expired retention fixture',
        status: 'SENT' as const,
        createdAt: new Date(Date.now() - 100 * 24 * 3600 * 1000),
      })),
    )
    .returning();
  const result = await withTenantTransaction(a.id, () => executeRetentionSweep());
  assert.ok(result.emailMessagesCleaned >= 2);
  for (const row of rows) {
    assert.deepEqual(await db.select().from(emailMessages).where(eq(emailMessages.id, row.id)), []);
  }
});
