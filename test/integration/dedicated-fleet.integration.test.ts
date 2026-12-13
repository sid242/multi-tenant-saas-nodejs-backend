import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { Job } from 'bullmq';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { platformRoles, platformStaff, tenantDbOperations, tenants } from '@/db/schema';
import {
  approveTenantDbOperation,
  cancelTenantDbOperation,
} from '@/modules/platform/platform-db-ops.service';
import { closeQueues } from '@/queues';
import { processDbOperation, type DbOpJobData } from '@/queues/workers/db-ops.worker';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
});

test('REM-08 dedicated-fleet dual approval, concurrent transitions, and cancellation before claim', async (t) => {
  const run = randomUUID();
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Fleet Test Tenant', slug: `fleet-${run}`, status: 'ACTIVE' })
    .returning();
  assert.ok(tenant);

  const [role] = await db.select().from(platformRoles).limit(1);
  assert.ok(role);

  const [requester, approverA, approverB] = await db
    .insert(platformStaff)
    .values([
      {
        email: `fleet-req-${run}@example.test`,
        displayName: 'Req Staff',
        passwordHash: 'hash',
        roleId: role.id,
        status: 'ACTIVE',
      },
      {
        email: `fleet-appa-${run}@example.test`,
        displayName: 'AppA Staff',
        passwordHash: 'hash',
        roleId: role.id,
        status: 'ACTIVE',
      },
      {
        email: `fleet-appb-${run}@example.test`,
        displayName: 'AppB Staff',
        passwordHash: 'hash',
        roleId: role.id,
        status: 'ACTIVE',
      },
    ])
    .returning();
  assert.ok(requester && approverA && approverB);

  await t.test('rejects same-person approval and allows only one concurrent approver', async () => {
    const [op] = await db
      .insert(tenantDbOperations)
      .values({
        tenantId: tenant.id,
        kind: 'VERIFY',
        status: 'QUEUED',
        requestedByStaffId: requester.id,
        reason: 'REM-08 concurrency check',
      })
      .returning();
    assert.ok(op);

    await assert.rejects(
      () => approveTenantDbOperation(op.id, requester.id, 'Self approve'),
      /Four-eyes approval violation/,
    );

    const results = await Promise.allSettled([
      approveTenantDbOperation(op.id, approverA.id, 'Approve A'),
      approveTenantDbOperation(op.id, approverB.id, 'Approve B'),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    const [persisted] = await db
      .select()
      .from(tenantDbOperations)
      .where(eq(tenantDbOperations.id, op.id));
    assert.ok(
      persisted?.approvedByStaffId === approverA.id ||
        persisted?.approvedByStaffId === approverB.id,
    );
  });

  await t.test('cancelled operation is skipped by db-ops worker without running', async () => {
    const [op] = await db
      .insert(tenantDbOperations)
      .values({
        tenantId: tenant.id,
        kind: 'VERIFY',
        status: 'QUEUED',
        requestedByStaffId: requester.id,
        approvedByStaffId: approverA.id,
        reason: 'REM-08 cancel before claim',
      })
      .returning();
    assert.ok(op);

    const cancelled = await cancelTenantDbOperation(op.id, approverB.id);
    assert.equal(cancelled.status, 'CANCELLED');

    const job = {
      data: {
        operationId: op.id,
        tenantId: tenant.id,
        kind: 'VERIFY',
        requestedByStaffId: requester.id,
        approvedByStaffId: approverA.id,
        reason: 'REM-08 cancel before claim',
      },
    } as unknown as Job<DbOpJobData>;

    const workerRes = await processDbOperation(job);
    assert.deepEqual(workerRes, { skipped: true, reason: 'CANCELLED' });
  });
});
