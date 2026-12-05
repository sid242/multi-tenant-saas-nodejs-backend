import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq, isNull } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { roles, tenantMemberRoles, tenantMembers, tenants, users } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { updateMemberRole } from '@/modules/access/members/tenants-members.service';
import {
  countTenantOwners,
  getEffectivePermissions,
  rbacRepo,
} from '@/modules/access/rbac/rbac.repository';
import { canonicalTenantRoleKey } from '@/modules/access/rbac/role-keys';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('a renamed system owner role still requires owner authority when assigned by its display name', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Owner grant fixture', slug: `owner-grant-${randomUUID()}` })
    .returning();
  const [operator, target] = await db
    .insert(users)
    .values(
      [1, 2].map(() => ({
        email: `owner-grant-${randomUUID()}@example.test`,
        status: 'ACTIVE' as const,
      })),
    )
    .returning();
  assert.ok(tenant);
  assert.ok(operator);
  assert.ok(target);
  const members = await db
    .insert(tenantMembers)
    .values([operator, target].map((user) => ({ tenantId: tenant.id, userId: user.id })))
    .returning();
  const member = members.find((record) => record.userId === target.id);
  assert.ok(member);
  const [owner] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.code, 'OWNER'), eq(roles.isSystem, true), isNull(roles.tenantId)));
  assert.ok(owner);
  const original = rbacRepo.findRolesByTenant;
  try {
    rbacRepo.findRolesByTenant = async () => [{ ...owner, name: 'Primary steward' }];
    await assert.rejects(updateMemberRole(tenant.id, operator.id, member.id, 'Primary steward'), {
      status: 403,
    });
  } finally {
    rbacRepo.findRolesByTenant = original;
  }
});

test('a custom role renamed OWNER cannot gain owner identity or satisfy the last-owner invariant', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Role identity fixture', slug: `role-${randomUUID()}` })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `role-${randomUUID()}@example.test`, status: 'ACTIVE' })
    .returning();
  assert.ok(tenant);
  assert.ok(user);
  const [owner] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.code, 'OWNER'), eq(roles.isSystem, true), isNull(roles.tenantId)))
    .limit(1);
  assert.ok(owner);
  await withTenantTransaction(tenant.id, async (tx) => {
    const [member] = await tx
      .insert(tenantMembers)
      .values({ tenantId: tenant.id, userId: user.id })
      .returning();
    const [role] = await tx
      .insert(roles)
      .values({ tenantId: tenant.id, name: 'Reviewer', code: 'REVIEWER' })
      .returning();
    assert.ok(member);
    assert.ok(role);
    await tx
      .insert(tenantMemberRoles)
      .values({ tenantId: tenant.id, memberId: member.id, roleId: role.id });
    await tx.update(roles).set({ name: 'OWNER' }).where(eq(roles.id, role.id));
    assert.deepEqual((await getEffectivePermissions(tenant.id, user.id)).roles, ['REVIEWER']);
    assert.equal(await countTenantOwners(tenant.id), 0);
    await tx
      .insert(tenantMemberRoles)
      .values({ tenantId: tenant.id, memberId: member.id, roleId: owner.id });
    assert.ok((await getEffectivePermissions(tenant.id, user.id)).roles.includes('OWNER'));
    assert.equal(await countTenantOwners(tenant.id), 1);
    assert.equal(canonicalTenantRoleKey({ ...role, code: 'OWNER' }), `CUSTOM_${role.id}`);
  });
});
