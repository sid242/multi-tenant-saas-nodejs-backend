import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { policies, rolePolicies, roles, tenants, users } from '@/db/schema';
import { provisionTenantTransaction } from '@/modules/tenants/tenants.repository';

after(async () => {
  await Promise.allSettled([closeRedisClients(), closeDb()]);
});

test('new workspaces bind explicit baseline policies to each non-owner system role', async (t) => {
  const [user] = await db
    .insert(users)
    .values({
      email: `default-pbac-${randomUUID()}@example.test`,
      firstName: 'Policy',
      lastName: 'Owner',
      passwordHash: 'unused',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(user);
  const cleanup: { tenantId?: string } = {};
  t.after(async () => {
    if (cleanup.tenantId) await db.delete(tenants).where(eq(tenants.id, cleanup.tenantId));
    await db.delete(users).where(eq(users.id, user.id));
  });
  const tenant = await provisionTenantTransaction({
    creatorUserId: user.id,
    name: 'Policy test',
    slug: `policy-${randomUUID()}`,
    planKey: 'FREE',
  });
  cleanup.tenantId = tenant.id;
  const bindings = await db
    .select({ code: roles.code, conditions: policies.conditions })
    .from(rolePolicies)
    .innerJoin(roles, eq(roles.id, rolePolicies.roleId))
    .innerJoin(policies, eq(policies.id, rolePolicies.policyId))
    .where(and(eq(rolePolicies.tenantId, tenant.id), eq(policies.tenantId, tenant.id)));
  assert.deepEqual(bindings.map((entry) => entry.code).sort(), ['ADMIN', 'MEMBER', 'VIEWER']);
  assert.ok(bindings.every((entry) => JSON.stringify(entry.conditions) === '{"always":true}'));
});
