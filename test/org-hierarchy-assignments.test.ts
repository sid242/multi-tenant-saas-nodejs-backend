import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  departments,
  memberDataScopes,
  memberHierarchy,
  shifts,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import * as assignmentsService from '@/modules/organization/assignments/assignments.service';
import * as hierarchyService from '@/modules/organization/hierarchy/hierarchy.service';
import * as orgService from '@/modules/organization/org.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

import { createGeoFixture, removeGeoFixture } from './fixtures/geo';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];
const createdGeoIds: number[] = [];

async function seedTenantAndMembers(count: number) {
  const tenantId = randomUUID();
  const slug = `org-test-${tenantId.slice(0, 8)}`;
  await db.insert(tenants).values({
    id: tenantId,
    name: `Org Test ${slug}`,
    slug,
  });
  createdTenantIds.push(tenantId);

  const memberIds: string[] = [];
  for (let i = 0; i < count; i++) {
    const userId = randomUUID();
    const memberId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email: `member-${i}-${userId.slice(0, 8)}@example.com`,
      firstName: `Member`,
      lastName: `${i}`,
    });
    createdUserIds.push(userId);

    await withTenantTransaction(tenantId, async (tx) => {
      await tx.insert(tenantMembers).values({
        id: memberId,
        tenantId,
        userId,
        status: 'ACTIVE',
      });
    });
    memberIds.push(memberId);
  }

  return { tenantId, memberIds };
}

after(async () => {
  for (const id of createdGeoIds) await removeGeoFixture(id);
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

test('Task 3.1: multi-level hierarchy move, cycle rejection, offboard reparenting, and rebuild parity', async () => {
  const { tenantId, memberIds } = await seedTenantAndMembers(4);
  const [mA, mB, mC, mD] = memberIds as [string, string, string, string];

  // Build A -> B -> C (A manages B, B manages C)
  await hierarchyService.setManager(tenantId, mB, mA);
  await hierarchyService.setManager(tenantId, mC, mB);

  const subtreeA = await withTenantTransaction(tenantId, async () =>
    hierarchyService.getSubtreeMemberIds(tenantId, mA),
  );
  assert.deepEqual(new Set(subtreeA), new Set([mB, mC]));

  // Cycle rejection: A cannot report to C (A's indirect subordinate)
  await assert.rejects(() => hierarchyService.setManager(tenantId, mA, mC), /cycle/i);

  // Move B (and subtree C) under D: D -> B -> C
  await hierarchyService.setManager(tenantId, mB, mD);

  const subtreeAAfter = await withTenantTransaction(tenantId, async () =>
    hierarchyService.getSubtreeMemberIds(tenantId, mA),
  );
  assert.equal(subtreeAAfter.length, 0);

  const subtreeDAfter = await withTenantTransaction(tenantId, async () =>
    hierarchyService.getSubtreeMemberIds(tenantId, mD),
  );
  assert.deepEqual(new Set(subtreeDAfter), new Set([mB, mC]));

  // Offboard reparenting: offboarding B reparents C to D
  await withTenantTransaction(tenantId, async (tx) => {
    const reparented = await hierarchyService.reparentDirectReportsOnOffboard(tenantId, mB, tx);
    assert.equal(reparented, 1);
  });

  const [cRow] = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({ managerMemberId: tenantMembers.managerMemberId })
      .from(tenantMembers)
      .where(eq(tenantMembers.id, mC)),
  );
  assert.equal(cRow?.managerMemberId, mD);

  // Rebuild parity: snapshot rows before and after rebuildTenantHierarchy
  const beforeRows = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({
        ancestorId: memberHierarchy.ancestorId,
        descendantId: memberHierarchy.descendantId,
        depth: memberHierarchy.depth,
      })
      .from(memberHierarchy)
      .where(eq(memberHierarchy.tenantId, tenantId)),
  );

  await hierarchyService.rebuildTenantHierarchy(tenantId);

  const afterRows = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({
        ancestorId: memberHierarchy.ancestorId,
        descendantId: memberHierarchy.descendantId,
        depth: memberHierarchy.depth,
      })
      .from(memberHierarchy)
      .where(eq(memberHierarchy.tenantId, tenantId)),
  );

  const normalize = (rows: typeof beforeRows) =>
    rows.map((r) => `${r.ancestorId}:${r.descendantId}:${r.depth}`).sort();
  assert.deepEqual(normalize(afterRows), normalize(beforeRows));
});

test('Task 2.1 & 2.3: cross-tenant department denial and scope dimension checks', async () => {
  const t1 = await seedTenantAndMembers(1);
  const t2 = await seedTenantAndMembers(1);
  const m1 = t1.memberIds[0]!;

  const deptT2 = await withTenantTransaction(t2.tenantId, async () =>
    orgService.createDepartment(t2.tenantId, { name: 'Sales T2', code: 'SLS2' }),
  );
  assert.ok(deptT2?.id);

  // Cross-tenant department cannot be assigned in t1 member scopes
  await assert.rejects(
    () =>
      orgService.replaceMemberScopes(t1.tenantId, m1, null, {
        departmentIds: [deptT2.id],
      }),
    /do not belong to this tenant/i,
  );

  const deptT1 = await withTenantTransaction(t1.tenantId, async () =>
    orgService.createDepartment(t1.tenantId, { name: 'Sales T1', code: 'SLS1' }),
  );
  const shiftT1 = await withTenantTransaction(t1.tenantId, async () =>
    orgService.createShift(t1.tenantId, {
      name: 'Morning',
      startTime: '09:00',
      endTime: '18:00',
      timezone: 'Asia/Kolkata',
    }),
  );
  assert.ok(deptT1?.id);
  assert.ok(shiftT1?.id);

  const geoId = await createGeoFixture();
  createdGeoIds.push(geoId);
  const scopes = await orgService.replaceMemberScopes(t1.tenantId, m1, null, {
    departmentIds: [deptT1.id],
    shiftIds: [shiftT1.id],
    geoScopes: [{ geoLevel: 2, geoEntityId: geoId, includeChildren: true }],
  });
  assert.deepEqual(scopes.departmentIds, [deptT1.id]);
  assert.deepEqual(scopes.shiftIds, [shiftT1.id]);
  assert.equal(scopes.geoScopes.length, 1);

  // DB CHECK constraint enforces dimension-matching columns on MemberDataScope
  await assert.rejects(async () => {
    await withTenantTransaction(t1.tenantId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO "MemberDataScope" ("tenantId", "memberId", "dimension", "shiftId")
        VALUES (${t1.tenantId}::uuid, ${m1}::uuid, 'DEPARTMENT', ${shiftT1.id}::uuid)
      `);
    });
  });

  // Clean up shift/dept smoke
  await withTenantTransaction(t1.tenantId, async (tx) => {
    await tx.delete(memberDataScopes).where(eq(memberDataScopes.tenantId, t1.tenantId));
    await tx.delete(departments).where(eq(departments.tenantId, t1.tenantId));
    await tx.delete(shifts).where(eq(shifts.tenantId, t1.tenantId));
  });
});

test('Task 4.1: active assignment uniqueness, unassign, and bulk reassignment', async () => {
  const { tenantId, memberIds } = await seedTenantAndMembers(2);
  const [m1, m2] = memberIds as [string, string];
  const entityId = randomUUID();

  await withTenantTransaction(tenantId, async (tx) => {
    const a1 = await assignmentsService.assignEntity(tenantId, 'Lead', entityId, m1, m2, tx);
    assert.ok(a1?.id);

    // Idempotent duplicate active assignment returns existing row without error
    const a2 = await assignmentsService.assignEntity(tenantId, 'Lead', entityId, m1, m2, tx);
    assert.equal(a2?.id, a1?.id);

    const assignedBefore = await assignmentsService.listMemberAssignedEntityIds(
      tenantId,
      m1,
      'Lead',
      tx,
    );
    assert.deepEqual(assignedBefore, [entityId]);

    const reassignedCount = await assignmentsService.reassignAllEntities(tenantId, m1, m2, m2, tx);
    assert.equal(reassignedCount, 1);

    const m1After = await assignmentsService.listMemberAssignedEntityIds(tenantId, m1, 'Lead', tx);
    const m2After = await assignmentsService.listMemberAssignedEntityIds(tenantId, m2, 'Lead', tx);
    assert.deepEqual(m1After, []);
    assert.deepEqual(m2After, [entityId]);

    const removed = await assignmentsService.unassignEntity(tenantId, 'Lead', entityId, m2, tx);
    assert.equal(removed, true);
  });
});
