import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { leads, tenantMembers, tenants, users } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { policiesService } from '@/modules/access/pbac/admin/policies.service';
import { buildActorContextForMember } from '@/modules/access/pbac/context/actor-context.service';
import { compileConditionTreeToSql } from '@/modules/access/pbac/engine/pbac.compiler';
import { evaluateConditionTree } from '@/modules/access/pbac/engine/pbac.evaluator';
import type { ActorContext, PolicyConditionTree } from '@/modules/access/pbac/engine/pbac.types';
import * as assignmentsService from '@/modules/organization/assignments/assignments.service';
import * as hierarchyService from '@/modules/organization/hierarchy/hierarchy.service';
import * as orgService from '@/modules/organization/org.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

import { createGeoFixture, removeGeoFixture } from './fixtures/geo';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];
const createdGeoIds: number[] = [];

async function seedTenantWithMembers(count: number) {
  const tenantId = randomUUID();
  const slug = `pbac-parity-${tenantId.slice(0, 8)}`;
  await db.insert(tenants).values({
    id: tenantId,
    name: `PBAC Parity ${slug}`,
    slug,
  });
  createdTenantIds.push(tenantId);

  const memberIds: string[] = [];
  const userIds: string[] = [];
  for (let i = 0; i < count; i++) {
    const userId = randomUUID();
    const memberId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email: `pbac-${i}-${userId.slice(0, 8)}@example.com`,
      firstName: 'PBAC',
      lastName: `${i}`,
    });
    createdUserIds.push(userId);
    userIds.push(userId);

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

  return { tenantId, memberIds, userIds };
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

test('Task 5.2: Postgres SQL compiler & in-memory evaluator parity for $assignedTo, $inTeamOf, $isNull, $isNotNull', async () => {
  const { tenantId, memberIds } = await seedTenantWithMembers(3);
  const [managerId, reportId, outsiderId] = memberIds as [string, string, string];

  await hierarchyService.setManager(tenantId, reportId, managerId);

  const leadUnassignedId = randomUUID();
  const leadReportOwnedId = randomUUID();
  const leadExtraAssignedId = randomUUID();

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(leads).values([
      {
        id: leadUnassignedId,
        tenantId,
        name: 'Unassigned Lead',
        email: 'unassigned@example.com',
        assignedMemberId: null,
        notes: null,
      },
      {
        id: leadReportOwnedId,
        tenantId,
        name: 'Report Owned Lead',
        email: 'report@example.com',
        assignedMemberId: reportId,
        notes: 'has note',
      },
      {
        id: leadExtraAssignedId,
        tenantId,
        name: 'Collaborator Assigned Lead',
        email: 'collab@example.com',
        assignedMemberId: outsiderId,
        notes: 'collab note',
      },
    ]);
    await assignmentsService.assignEntity(
      tenantId,
      'Lead',
      leadExtraAssignedId,
      managerId,
      managerId,
      tx,
    );
  });

  const actor: ActorContext = await withTenantTransaction(tenantId, async () =>
    buildActorContextForMember({
      tenantId,
      userId: '00000000-0000-0000-0000-000000000001',
      memberId: managerId,
      roleKeys: ['MANAGER'],
    }),
  );

  const cols = leads as unknown as Record<string, PgColumn>;

  // 1. $assignedTo matches EntityAssignment row for managerId
  const assignedTree: PolicyConditionTree = {
    attribute: 'resource.id',
    operator: '$assignedTo',
    value: 'Lead',
  };
  const assignedSql = compileConditionTreeToSql(assignedTree, cols, actor);
  const assignedRows = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.tenantId, tenantId), assignedSql)),
  );
  assert.deepEqual(
    assignedRows.map((r) => r.id),
    [leadExtraAssignedId],
  );
  assert.equal(
    evaluateConditionTree(assignedTree, {
      actor,
      resource: { id: leadExtraAssignedId, assignedMemberIds: [managerId] },
    }),
    true,
  );
  assert.equal(
    evaluateConditionTree(assignedTree, {
      actor,
      resource: { id: leadUnassignedId, assignedMemberIds: [] },
    }),
    false,
  );

  // 2. $inTeamOf: inline teamMemberIds array AND null-cap SQL subquery produce identical rows
  const teamTree: PolicyConditionTree = {
    attribute: 'resource.assignedMemberId',
    operator: '$inTeamOf',
    value: 'actor.memberId',
  };
  const inlineSql = compileConditionTreeToSql(teamTree, cols, actor);
  const subqueryActor: ActorContext = { ...actor, teamMemberIds: null };
  const subquerySql = compileConditionTreeToSql(teamTree, cols, subqueryActor);

  const [inlineRows, subqueryRows] = await withTenantTransaction(tenantId, async (tx) =>
    Promise.all([
      tx
        .select({ id: leads.id })
        .from(leads)
        .where(and(eq(leads.tenantId, tenantId), inlineSql)),
      tx
        .select({ id: leads.id })
        .from(leads)
        .where(and(eq(leads.tenantId, tenantId), subquerySql)),
    ]),
  );
  assert.deepEqual(
    inlineRows.map((r) => r.id),
    [leadReportOwnedId],
  );
  assert.deepEqual(
    subqueryRows.map((r) => r.id),
    [leadReportOwnedId],
  );
  assert.equal(
    evaluateConditionTree(teamTree, { actor, resource: { assignedMemberId: reportId } }),
    true,
  );
  assert.equal(
    evaluateConditionTree(teamTree, { actor, resource: { assignedMemberId: outsiderId } }),
    false,
  );

  // 3. $isNull / $isNotNull parity
  const isNullTree: PolicyConditionTree = {
    attribute: 'resource.notes',
    operator: '$isNull',
    value: null,
  };
  const isNotNullTree: PolicyConditionTree = {
    attribute: 'resource.notes',
    operator: '$isNotNull',
    value: null,
  };
  const nullSql = compileConditionTreeToSql(isNullTree, cols, actor);
  const notNullSql = compileConditionTreeToSql(isNotNullTree, cols, actor);

  const [nullRows, notNullRows] = await withTenantTransaction(tenantId, async (tx) =>
    Promise.all([
      tx
        .select({ id: leads.id })
        .from(leads)
        .where(and(eq(leads.tenantId, tenantId), nullSql)),
      tx
        .select({ id: leads.id })
        .from(leads)
        .where(and(eq(leads.tenantId, tenantId), notNullSql)),
    ]),
  );
  assert.deepEqual(
    nullRows.map((r) => r.id),
    [leadUnassignedId],
  );
  assert.equal(notNullRows.length, 2);
  assert.equal(evaluateConditionTree(isNullTree, { actor, resource: { notes: null } }), true);
  assert.equal(evaluateConditionTree(isNotNullTree, { actor, resource: { notes: 'x' } }), true);
});

test('Task 5.1 & 5.3: buildActorContext caching/invalidation and policy templates', async () => {
  const { tenantId, memberIds, userIds } = await seedTenantWithMembers(1);
  const memberId = memberIds[0]!;
  const userId = userIds[0]!;

  const dept = await withTenantTransaction(tenantId, async () =>
    orgService.createDepartment(tenantId, { name: 'Enterprise', code: 'ENT' }),
  );
  assert.ok(dept?.id);

  const ctxBefore = await withTenantTransaction(tenantId, async () =>
    buildActorContextForMember({ tenantId, userId, memberId, roleKeys: ['MEMBER'] }),
  );
  assert.deepEqual(ctxBefore.departmentIds, []);

  const geoId = await createGeoFixture();
  createdGeoIds.push(geoId);
  await orgService.replaceMemberScopes(tenantId, memberId, null, {
    departmentIds: [dept.id],
    geoScopes: [{ geoLevel: 2, geoEntityId: geoId, includeChildren: false }],
  });

  // Version bump invalidates cached actor context
  const ctxAfter = await withTenantTransaction(tenantId, async () =>
    buildActorContextForMember({ tenantId, userId, memberId, roleKeys: ['MEMBER'] }),
  );
  assert.deepEqual(ctxAfter.departmentIds, [dept.id]);
  assert.deepEqual(ctxAfter.geoIds, [String(geoId)]);

  // Policy templates expand into valid Policy rows
  const allPolicy = await policiesService.createPolicyFromTemplate(tenantId, {
    templateKey: 'ALL',
    resource: 'leads',
    action: 'read',
    priority: 5,
  });
  assert.equal(allPolicy.resource, 'leads');
  assert.equal(allPolicy.action, 'read');
  assert.equal(
    evaluateConditionTree(allPolicy.conditions as PolicyConditionTree, {
      actor: ctxAfter,
      resource: { tenantId },
    }),
    true,
  );
});

test('Hierarchical Geo PBAC: All India vs Gujarat State vs Ahmedabad District parity', async () => {
  const { tenantId, memberIds } = await seedTenantWithMembers(1);
  const memberId = memberIds[0]!;
  const cols = leads as unknown as Record<string, PgColumn>;

  const INDIA_ID = 100;
  const GUJARAT_ID = 24;
  const MAHARASHTRA_ID = 27;
  const AHMEDABAD_ID = 2401;
  const SURAT_ID = 2402;
  const MUMBAI_ID = 2701;

  const leadAhmedabadId = randomUUID();
  const leadSuratId = randomUUID();
  const leadMumbaiId = randomUUID();

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(leads).values([
      {
        id: leadAhmedabadId,
        tenantId,
        name: 'Ahmedabad Prospect',
        email: 'amd@example.com',
        stateGeoId: GUJARAT_ID,
        districtGeoId: AHMEDABAD_ID,
      },
      {
        id: leadSuratId,
        tenantId,
        name: 'Surat Prospect',
        email: 'srt@example.com',
        stateGeoId: GUJARAT_ID,
        districtGeoId: SURAT_ID,
      },
      {
        id: leadMumbaiId,
        tenantId,
        name: 'Mumbai Prospect',
        email: 'bom@example.com',
        stateGeoId: MAHARASHTRA_ID,
        districtGeoId: MUMBAI_ID,
      },
    ]);
  });

  const geoPolicy = await policiesService.createPolicyFromTemplate(tenantId, {
    templateKey: 'GEO',
    resource: 'leads',
    action: 'read',
    priority: 10,
  });
  const tree = geoPolicy.conditions as PolicyConditionTree;

  // 1. All-India actor (expanded country + all states + all districts)
  const indiaActor: ActorContext = {
    userId: 'u-india',
    tenantId,
    memberId,
    roleKeys: ['NATIONAL_HEAD'],
    geoIds: [
      String(INDIA_ID),
      String(GUJARAT_ID),
      String(MAHARASHTRA_ID),
      String(AHMEDABAD_ID),
      String(SURAT_ID),
      String(MUMBAI_ID),
    ],
  };
  const indiaRows = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.tenantId, tenantId), compileConditionTreeToSql(tree, cols, indiaActor))),
  );
  assert.equal(indiaRows.length, 3);
  assert.equal(
    evaluateConditionTree(tree, {
      actor: indiaActor,
      resource: { stateGeoId: MAHARASHTRA_ID, districtGeoId: MUMBAI_ID },
    }),
    true,
  );

  // 2. Gujarat-level actor (Gujarat + Ahmedabad + Surat)
  const gujaratActor: ActorContext = {
    ...indiaActor,
    roleKeys: ['STATE_HEAD'],
    geoIds: [String(GUJARAT_ID), String(AHMEDABAD_ID), String(SURAT_ID)],
  };
  const gujaratRows = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(eq(leads.tenantId, tenantId), compileConditionTreeToSql(tree, cols, gujaratActor)),
      ),
  );
  assert.deepEqual(new Set(gujaratRows.map((r) => r.id)), new Set([leadAhmedabadId, leadSuratId]));
  assert.equal(
    evaluateConditionTree(tree, {
      actor: gujaratActor,
      resource: { stateGeoId: GUJARAT_ID, districtGeoId: SURAT_ID },
    }),
    true,
  );
  assert.equal(
    evaluateConditionTree(tree, {
      actor: gujaratActor,
      resource: { stateGeoId: MAHARASHTRA_ID, districtGeoId: MUMBAI_ID },
    }),
    false,
  );

  // 3. Ahmedabad-only actor (Ahmedabad district only, NOT Surat or Mumbai)
  const ahmedabadActor: ActorContext = {
    ...indiaActor,
    roleKeys: ['CITY_AGENT'],
    geoIds: [String(AHMEDABAD_ID)],
  };
  const ahmedabadRows = await withTenantTransaction(tenantId, async (tx) =>
    tx
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(eq(leads.tenantId, tenantId), compileConditionTreeToSql(tree, cols, ahmedabadActor)),
      ),
  );
  assert.deepEqual(
    ahmedabadRows.map((r) => r.id),
    [leadAhmedabadId],
  );
  assert.equal(
    evaluateConditionTree(tree, {
      actor: ahmedabadActor,
      resource: { stateGeoId: GUJARAT_ID, districtGeoId: AHMEDABAD_ID },
    }),
    true,
  );
  assert.equal(
    evaluateConditionTree(tree, {
      actor: ahmedabadActor,
      resource: { stateGeoId: GUJARAT_ID, districtGeoId: SURAT_ID },
    }),
    false,
  );
});
