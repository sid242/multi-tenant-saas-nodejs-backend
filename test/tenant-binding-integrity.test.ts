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
  const a = await fixture();
  const b = await fixture();
  await assert.rejects(
    db
      .insert(tenantMemberRoles)
      .values({ tenantId: a.tenant.id, memberId: a.member.id, roleId: b.role.id }),
  );
  await assert.rejects(
    db
      .insert(tenantMemberRoles)
      .values({ tenantId: b.tenant.id, memberId: a.member.id, roleId: a.role.id }),
  );
  await withTenantTransaction(a.tenant.id, async (tx) => {
    await tx
      .insert(tenantMemberRoles)
      .values({ tenantId: a.tenant.id, memberId: a.member.id, roleId: a.role.id });
  });
});

test('role and group policy bindings cannot cross tenants', async () => {
  const a = await fixture();
  const b = await fixture();
  await assert.rejects(
    db
      .insert(rolePolicies)
      .values({ tenantId: a.tenant.id, roleId: a.role.id, policyId: b.policy.id }),
  );
  await assert.rejects(
    db
      .insert(groupPolicies)
      .values({ tenantId: a.tenant.id, groupId: a.group.id, policyId: b.policy.id }),
  );
  await assert.rejects(
    db.insert(userGroupRoles).values({ groupId: a.group.id, roleId: b.role.id }),
  );
  await db
    .insert(rolePolicies)
    .values({ tenantId: a.tenant.id, roleId: a.role.id, policyId: a.policy.id });
  await db
    .insert(groupPolicies)
    .values({ tenantId: a.tenant.id, groupId: a.group.id, policyId: a.policy.id });
});

test('group membership requires an existing member of the same workspace', async () => {
  const a = await fixture();
  const b = await fixture();
  await assert.rejects(
    db
      .insert(userGroupMembers)
      .values({ tenantId: a.tenant.id, groupId: a.group.id, userId: b.user.id }),
  );
  await assert.rejects(
    db
      .insert(userGroupMembers)
      .values({ tenantId: b.tenant.id, groupId: a.group.id, userId: a.user.id }),
  );
  await db
    .insert(userGroupMembers)
    .values({ tenantId: a.tenant.id, groupId: a.group.id, userId: a.user.id });
});

test('changing parent ownership cannot invalidate existing binding guarantees', async () => {
  const a = await fixture();
  const b = await fixture();
  await assert.rejects(
    db.update(roles).set({ tenantId: b.tenant.id }).where(eq(roles.id, a.role.id)),
  );
  await assert.rejects(
    db
      .update(tenantMembers)
      .set({ tenantId: b.tenant.id })
      .where(eq(tenantMembers.id, a.member.id)),
  );
  await assert.rejects(
    db.update(policies).set({ tenantId: b.tenant.id }).where(eq(policies.id, a.policy.id)),
  );
  await assert.rejects(
    db.update(userGroups).set({ tenantId: b.tenant.id }).where(eq(userGroups.id, a.group.id)),
  );
});
