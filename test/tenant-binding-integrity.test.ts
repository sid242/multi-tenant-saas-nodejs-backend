import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  groupPolicies,
  policies,
  rolePolicies,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  userGroupMembers,
  userGroupRoles,
  userGroups,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});
async function fixture() {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Binding fixture', slug: `binding-${randomUUID()}` })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `binding-${randomUUID()}@example.test` })
    .returning();
  assert.ok(tenant);
  assert.ok(user);
  const [member] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenant.id, userId: user.id })
    .returning();
  const [role] = await db
    .insert(roles)
    .values({ tenantId: tenant.id, name: 'Binding role', code: 'BINDING' })
    .returning();
  const [policy] = await db
    .insert(policies)
    .values({
      tenantId: tenant.id,
      name: 'Binding policy',
      resource: 'files',
      action: 'read',
      effect: 'allow',
      conditions: { always: true },
    })
    .returning();
  const [group] = await db
    .insert(userGroups)
    .values({ tenantId: tenant.id, name: 'Binding group', slug: `binding-${randomUUID()}` })
    .returning();
  assert.ok(member);
  assert.ok(role);
  assert.ok(policy);
  assert.ok(group);
  return { tenant, user, member, role, policy, group };
}

test('member role bindings reject foreign roles and forged tenant ownership, including privileged callers', async () => {
  const bindingTenant = await fixture();
  const foreignTenant = await fixture();
  await assert.rejects(
    db.insert(tenantMemberRoles).values({
      tenantId: bindingTenant.tenant.id,
      memberId: bindingTenant.member.id,
      roleId: foreignTenant.role.id,
    }),
  );
  await assert.rejects(
    db.insert(tenantMemberRoles).values({
      tenantId: foreignTenant.tenant.id,
      memberId: bindingTenant.member.id,
      roleId: bindingTenant.role.id,
    }),
  );
  await withTenantTransaction(bindingTenant.tenant.id, async (tx) => {
    await tx.insert(tenantMemberRoles).values({
      tenantId: bindingTenant.tenant.id,
      memberId: bindingTenant.member.id,
      roleId: bindingTenant.role.id,
    });
  });
});

test('role and group policy bindings cannot cross tenants', async () => {
  const bindingTenant = await fixture();
  const foreignTenant = await fixture();
  await assert.rejects(
    db.insert(rolePolicies).values({
      tenantId: bindingTenant.tenant.id,
      roleId: bindingTenant.role.id,
      policyId: foreignTenant.policy.id,
    }),
  );
  await assert.rejects(
    db.insert(groupPolicies).values({
      tenantId: bindingTenant.tenant.id,
      groupId: bindingTenant.group.id,
      policyId: foreignTenant.policy.id,
    }),
  );
  await assert.rejects(
    db
      .insert(userGroupRoles)
      .values({ groupId: bindingTenant.group.id, roleId: foreignTenant.role.id }),
  );
  await db.insert(rolePolicies).values({
    tenantId: bindingTenant.tenant.id,
    roleId: bindingTenant.role.id,
    policyId: bindingTenant.policy.id,
  });
  await db.insert(groupPolicies).values({
    tenantId: bindingTenant.tenant.id,
    groupId: bindingTenant.group.id,
    policyId: bindingTenant.policy.id,
  });
});

test('group membership requires an existing member of the same workspace', async () => {
  const bindingTenant = await fixture();
  const foreignTenant = await fixture();
  await assert.rejects(
    db.insert(userGroupMembers).values({
      tenantId: bindingTenant.tenant.id,
      groupId: bindingTenant.group.id,
      userId: foreignTenant.user.id,
    }),
  );
  await assert.rejects(
    db.insert(userGroupMembers).values({
      tenantId: foreignTenant.tenant.id,
      groupId: bindingTenant.group.id,
      userId: bindingTenant.user.id,
    }),
  );
  await db.insert(userGroupMembers).values({
    tenantId: bindingTenant.tenant.id,
    groupId: bindingTenant.group.id,
    userId: bindingTenant.user.id,
  });
});

test('changing parent ownership cannot invalidate existing binding guarantees', async () => {
  const bindingTenant = await fixture();
  const foreignTenant = await fixture();
  await assert.rejects(
    db
      .update(roles)
      .set({ tenantId: foreignTenant.tenant.id })
      .where(eq(roles.id, bindingTenant.role.id)),
  );
  await assert.rejects(
    db
      .update(tenantMembers)
      .set({ tenantId: foreignTenant.tenant.id })
      .where(eq(tenantMembers.id, bindingTenant.member.id)),
  );
  await assert.rejects(
    db
      .update(policies)
      .set({ tenantId: foreignTenant.tenant.id })
      .where(eq(policies.id, bindingTenant.policy.id)),
  );
  await assert.rejects(
    db
      .update(userGroups)
      .set({ tenantId: foreignTenant.tenant.id })
      .where(eq(userGroups.id, bindingTenant.group.id)),
  );
});
