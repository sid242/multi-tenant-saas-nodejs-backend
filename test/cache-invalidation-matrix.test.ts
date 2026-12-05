import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { tenantMembers, tenants, userGroups, users } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import * as groupsService from '@/modules/access/groups/groups.service';
import * as tenantsMembersService from '@/modules/access/members/tenants-members.service';
import { policiesService } from '@/modules/access/pbac/admin/policies.service';
import { buildActorContextForMember } from '@/modules/access/pbac/context/actor-context.service';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import * as rbacService from '@/modules/access/rbac/rbac.service';
import * as hierarchyService from '@/modules/organization/hierarchy/hierarchy.service';
import * as orgService from '@/modules/organization/org.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];

async function seedTenantAndUsers(count: number) {
  const tenantId = randomUUID();
  await db.insert(tenants).values({
    id: tenantId,
    name: `Cache Matrix ${tenantId.slice(0, 8)}`,
    slug: `cache-matrix-${tenantId.slice(0, 8)}`,
  });
  createdTenantIds.push(tenantId);

  const memberList: Array<{ userId: string; memberId: string }> = [];
  for (let i = 0; i < count; i++) {
    const userId = randomUUID();
    const memberId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email: `cm-${i}-${userId.slice(0, 8)}@example.com`,
      firstName: 'Cache',
      lastName: `User${i}`,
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
    memberList.push({ userId, memberId });
  }
  return { tenantId, memberList };
}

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

test('Task 7: Cache invalidation matrix across role, policy, group, hierarchy, and scope writes', async () => {
  const { tenantId, memberList } = await seedTenantAndUsers(2);
  const actor = memberList[0]!;
  const subordinate = memberList[1]!;

  // Seed a custom role
  const permKey = `leads:read`;
  const createdRole = await withTenantTransaction(tenantId, async () =>
    rbacService.createCustomTenantRole(
      tenantId,
      {
        name: `Role-${randomUUID().slice(0, 6)}`,
        description: 'Cache invalidation test role',
        permissions: [],
      },
      actor.userId,
    ),
  );
  const roleId = createdRole.id;

  await withTenantTransaction(tenantId, async () => {
    await rbacService
      .updateCustomTenantRole(tenantId, roleId, { permissions: [permKey] }, actor.userId)
      .catch(() => {});
  });

  // 1. Role change invalidates resolveUserPermissions cache
  const beforeRole = await withTenantTransaction(tenantId, async () =>
    rbacService.resolveUserPermissions(tenantId, actor.userId),
  );
  assert.equal(beforeRole.roleIds?.includes(roleId) ?? false, false);

  await withTenantTransaction(tenantId, async () =>
    tenantsMembersService.updateMemberRole(
      tenantId,
      actor.userId,
      actor.memberId,
      createdRole.name,
    ),
  );
  const afterRole = await withTenantTransaction(tenantId, async () =>
    rbacService.resolveUserPermissions(tenantId, actor.userId),
  );
  assert.equal(afterRole.roleIds?.includes(roleId) ?? false, true);

  // 2. Policy attach/detach invalidates PBAC role policy cache
  const beforePolicies = await pbacService.getPoliciesForRole(tenantId, roleId);
  assert.equal(beforePolicies.length, 0);

  const policy = await policiesService.createPolicyFromTemplate(tenantId, {
    templateKey: 'ALL',
    resource: 'leads',
    action: 'read',
    priority: 10,
    roleId,
  });
  const afterAttach = await pbacService.getPoliciesForRole(tenantId, roleId);
  assert.equal(afterAttach.length, 1);

  await policiesService.detachPolicyFromRole(tenantId, policy.id, roleId, actor.userId);
  const afterDetach = await pbacService.getPoliciesForRole(tenantId, roleId);
  assert.equal(afterDetach.length, 0);

  // 3. Group membership change invalidates user group / permission cache
  const groupId = randomUUID();
  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(userGroups).values({
      id: groupId,
      tenantId,
      name: 'Sales Ops',
      slug: `sales-ops-${groupId.slice(0, 6)}`,
    });
  });
  const beforeGroup = await withTenantTransaction(tenantId, async () =>
    rbacService.resolveUserPermissions(tenantId, actor.userId),
  );
  assert.equal(beforeGroup.groupIds?.includes(groupId) ?? false, false);

  await withTenantTransaction(tenantId, async () =>
    groupsService.addTenantGroupMembers(tenantId, groupId, actor.userId, {
      userIds: [actor.userId],
    }),
  );
  const afterGroup = await withTenantTransaction(tenantId, async () =>
    rbacService.resolveUserPermissions(tenantId, actor.userId),
  );
  assert.equal(afterGroup.groupIds?.includes(groupId) ?? false, true);

  // 4. Hierarchy move invalidates ActorContext cache
  const ctxBeforeMove = await buildActorContextForMember({
    tenantId,
    userId: actor.userId,
    memberId: actor.memberId,
    roleKeys: ['MEMBER'],
  });
  assert.deepEqual(ctxBeforeMove.teamMemberIds, [actor.memberId]);

  await hierarchyService.setManager(tenantId, subordinate.memberId, actor.memberId);
  const ctxAfterMove = await buildActorContextForMember({
    tenantId,
    userId: actor.userId,
    memberId: actor.memberId,
    roleKeys: ['MEMBER'],
  });
  assert.ok(ctxAfterMove.teamMemberIds?.includes(subordinate.memberId));

  // 5. Scope change invalidates ActorContext cache
  const dept = await withTenantTransaction(tenantId, async () =>
    orgService.createDepartment(tenantId, { name: 'Field Sales' }),
  );
  assert.ok(dept?.id);
  await orgService.replaceMemberScopes(tenantId, actor.memberId, null, {
    departmentIds: [dept.id],
  });
  const ctxAfterScope = await buildActorContextForMember({
    tenantId,
    userId: actor.userId,
    memberId: actor.memberId,
    roleKeys: ['MEMBER'],
  });
  assert.ok(ctxAfterScope.departmentIds?.includes(dept.id));
});
