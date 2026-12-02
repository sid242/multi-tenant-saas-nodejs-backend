import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  dataExportRequests,
  emailMessages,
  platformRoles,
  platformStaff,
  tenantLegalHolds,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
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

test('held rows cannot starve a retention batch and export object inventory is preserved', async () => {
  const [held, free] = await db
    .insert(tenants)
    .values([
      { name: 'Held', slug: `held-${randomUUID()}` },
      { name: 'Free', slug: `free-${randomUUID()}` },
    ])
    .returning();
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `RETENTION_${randomUUID()}`, name: 'Retention fixture' })
    .returning();
  assert.ok(held && free && role);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@example.test`,
      displayName: 'Retention fixture',
      passwordHash: 'unused',
      roleId: role.id,
    })
    .returning();
  const [heldUser, freeUser] = await db
    .insert(users)
    .values([{ email: `${randomUUID()}@example.test` }, { email: `${randomUUID()}@example.test` }])
    .returning();
  assert.ok(staff && heldUser && freeUser);
  const [hold] = await db
    .insert(tenantLegalHolds)
    .values({ tenantId: held.id, reason: 'Retention regression', placedByStaffId: staff.id })
    .returning();
  assert.ok(hold);
  await db.insert(tenantMembers).values({ tenantId: held.id, userId: heldUser.id });
  const heldRows = await db
    .insert(emailMessages)
    .values(
      Array.from({ length: 501 }, () => ({
        tenantId: held.id,
        to: 'fixture@example.test',
        subject: 'Held',
        status: 'SENT' as const,
        createdAt: new Date('1980-01-01'),
      })),
    )
    .returning({ id: emailMessages.id });
  const [eligible] = await db
    .insert(emailMessages)
    .values({
      tenantId: free.id,
      to: 'fixture@example.test',
      subject: 'Eligible',
      status: 'SENT',
      createdAt: new Date('1981-01-01'),
    })
    .returning();
  const exports = await db
    .insert(dataExportRequests)
    .values(
      [
        { userId: freeUser.id, tenantId: held.id, scope: 'TENANT' as const },
        { userId: heldUser.id, tenantId: null, scope: 'USER' as const },
        { userId: freeUser.id, tenantId: free.id, scope: 'TENANT' as const },
      ].map((row) => ({
        ...row,
        status: 'COMPLETED' as const,
        fileKey: `fixture/${randomUUID()}`,
        downloadUrl: 'https://example.test/expired',
        createdAt: new Date('1981-01-01'),
      })),
    )
    .returning();
  assert.ok(eligible && exports[0] && exports[1] && exports[2]);
  try {
    await executeRetentionSweep({ dryRun: true });
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.id, eligible.id))).length,
      1,
    );
    await executeRetentionSweep();
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.id, eligible.id))).length,
      0,
    );
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.tenantId, held.id))).length,
      heldRows.length,
    );
    for (const entry of exports) {
      const [stored] = await db
        .select()
        .from(dataExportRequests)
        .where(eq(dataExportRequests.id, entry.id));
      assert.equal(stored?.fileKey, entry.fileKey);
      assert.equal(stored?.downloadUrl, entry.id === exports[2]?.id ? null : entry.downloadUrl);
    }
  } finally {
    await db.delete(tenantLegalHolds).where(eq(tenantLegalHolds.id, hold.id));
    await db.delete(emailMessages).where(eq(emailMessages.tenantId, held.id));
    for (const entry of exports)
      await db.delete(dataExportRequests).where(eq(dataExportRequests.id, entry.id));
  }
});
