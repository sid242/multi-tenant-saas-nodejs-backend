import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  leads,
  policies,
  rolePolicies,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { buildActorContextForMember } from '@/modules/access/pbac/context/actor-context.service';
import { evaluatePolicies } from '@/modules/access/pbac/engine/pbac.evaluator';
import { resolveUserPermissions } from '@/modules/access/rbac/rbac.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
});

test('REM-03 role, scope, explicit deny, temporal grant, and cross-tenant isolation matrix', async (t) => {
  const run = randomUUID();

  const [tenantA, tenantB] = await db
    .insert(tenants)
    .values([
      { name: 'Matrix Tenant A', slug: `matrix-a-${run}`, status: 'ACTIVE' },
      { name: 'Matrix Tenant B', slug: `matrix-b-${run}`, status: 'ACTIVE' },
    ])
    .returning();
  assert.ok(tenantA && tenantB);

  const [userA, userB] = await db
    .insert(users)
    .values([
      { email: `matrix-a-${run}@example.test`, firstName: 'UserA', status: 'ACTIVE' },
      { email: `matrix-b-${run}@example.test`, firstName: 'UserB', status: 'ACTIVE' },
    ])
    .returning();
  assert.ok(userA && userB);

  const [memberA] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenantA.id, userId: userA.id, status: 'ACTIVE' })
    .returning();
  const [memberB] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenantB.id, userId: userB.id, status: 'ACTIVE' })
    .returning();
  assert.ok(memberA && memberB);

  await t.test('explicit DENY overrides ALLOW and missing attributes fail closed', async () => {
    const allowPolicy = {
      id: randomUUID(),
      tenantId: tenantA.id,
      name: 'Allow Leads Read',
      description: null,
      resource: 'leads',
      action: 'leads:read',
      effect: 'allow' as const,
      conditions: {
        all: [
          {
            attribute: 'resource.departmentId',
            operator: '$eq' as const,
            value: 'actor.departmentId',
          },
        ],
      },
      priority: 10,
      isActive: true,
      createdBy: null,
      updatedBy: null,
      createdByMemberId: null,
      updatedByMemberId: null,
      createdByStaffId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const denyPolicy = {
      id: randomUUID(),
      tenantId: tenantA.id,
      name: 'Deny Sensitive Lead',
      description: null,
      resource: 'leads',
      action: 'leads:read',
      effect: 'deny' as const,
      conditions: {
        all: [{ attribute: 'resource.status', operator: '$eq' as const, value: 'lost' }],
      },
      priority: 10,
      isActive: true,
      createdBy: null,
      updatedBy: null,
      createdByMemberId: null,
      updatedByMemberId: null,
      createdByStaffId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const deptId = randomUUID();
    const actor = await buildActorContextForMember({
      userId: userA.id,
      tenantId: tenantA.id,
      memberId: memberA.id,
      roleKeys: ['MEMBER'],
      legacyDepartmentId: deptId,
    });

    // Matching department + non-lost -> allow
    const allowedRes = evaluatePolicies([allowPolicy, denyPolicy], {
      actor: { ...actor, departmentId: deptId },
      resource: { departmentId: deptId, status: 'new' },
    });
    assert.equal(allowedRes.allowed, true);

    // Matching department + lost -> explicit deny wins
    const deniedRes = evaluatePolicies([allowPolicy, denyPolicy], {
      actor: { ...actor, departmentId: deptId },
      resource: { departmentId: deptId, status: 'lost' },
    });
    assert.equal(deniedRes.allowed, false);
    assert.equal(deniedRes.effect, 'deny');

    // Missing resource attribute fails closed
    const missingAttrRes = evaluatePolicies([allowPolicy], {
      actor: { ...actor, departmentId: deptId },
      resource: { status: 'new' },
    });
    assert.equal(missingAttrRes.allowed, false);
  });

  await t.test(
    'temporal role assignments honor active window and exclude future/expired grants',
    async () => {
      const [activeRole, futureRole, expiredRole] = await db
        .insert(roles)
        .values([
          { tenantId: tenantA.id, code: `active-${run}`, name: 'Active Role', isSystem: false },
          { tenantId: tenantA.id, code: `future-${run}`, name: 'Future Role', isSystem: false },
          { tenantId: tenantA.id, code: `expired-${run}`, name: 'Expired Role', isSystem: false },
        ])
        .returning();
      assert.ok(activeRole && futureRole && expiredRole);

      const [activePolicy] = await db
        .insert(policies)
        .values({
          tenantId: tenantA.id,
          name: `Active Pol ${run}`,
          resource: 'leads',
          action: 'leads:read',
          effect: 'allow',
          conditions: { always: true },
          isActive: true,
        })
        .returning();
      assert.ok(activePolicy);

      await db.insert(rolePolicies).values({
        roleId: activeRole.id,
        policyId: activePolicy.id,
      });

      const now = Date.now();
      await db.insert(tenantMemberRoles).values([
        {
          tenantId: tenantA.id,
          memberId: memberA.id,
          roleId: activeRole.id,
          validFrom: new Date(now - 60_000),
          validTo: new Date(now + 60_000),
        },
        {
          tenantId: tenantA.id,
          memberId: memberA.id,
          roleId: futureRole.id,
          validFrom: new Date(now + 300_000),
          validTo: null,
        },
        {
          tenantId: tenantA.id,
          memberId: memberA.id,
          roleId: expiredRole.id,
          validFrom: null,
          validTo: new Date(now - 60_000),
        },
      ]);

      const authCtx = await withTenantTransaction(tenantA.id, () =>
        resolveUserPermissions(tenantA.id, userA.id),
      );
      assert.ok(authCtx);
      assert.ok(activeRole.code && futureRole.code && expiredRole.code);
      assert.ok(authCtx.roles.includes(activeRole.code));
      assert.equal(authCtx.roles.includes(futureRole.code), false);
      assert.equal(authCtx.roles.includes(expiredRole.code), false);
    },
  );

  await t.test('cross-tenant RLS blocks foreign-tenant lead reads and writes', async () => {
    const [leadB] = await withTenantTransaction(tenantB.id, (tx) =>
      tx
        .insert(leads)
        .values({
          tenantId: tenantB.id,
          name: 'Tenant B Confidential Lead',
          email: `lead-b-${run}@example.test`,
          status: 'new',
        })
        .returning(),
    );
    assert.ok(leadB);

    const crossRead = await withTenantTransaction(tenantA.id, (tx) =>
      tx.select().from(leads).where(eq(leads.id, leadB.id)),
    );
    assert.equal(crossRead.length, 0);

    const crossUpdate = await withTenantTransaction(tenantA.id, (tx) =>
      tx
        .update(leads)
        .set({ name: 'Hijacked' })
        .where(and(eq(leads.id, leadB.id), eq(leads.tenantId, tenantB.id)))
        .returning(),
    );
    assert.equal(crossUpdate.length, 0);
  });
});
