import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';
import express from 'express';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients } from '@/config/redis';
import {
  addresses,
  permissions,
  policies,
  rolePermissions,
  rolePolicies,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { errorHandler } from '@/middleware/error';
import addressRoutes from '@/modules/addresses/addresses.routes';
import { issueTokens } from '@/modules/identity/sessions/tokens';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('member directory access cannot expose private addresses; explicit readers cannot mutate them', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Address privacy', slug: `privacy-${randomUUID()}` })
    .returning();
  assert.ok(tenant);
  const tenantId = tenant.id;
  async function actor(permissionKey: string) {
    const [user] = await db
      .insert(users)
      .values({ email: `${randomUUID()}@example.test`, status: 'ACTIVE' })
      .returning();
    const [role] = await db
      .insert(roles)
      .values({ name: randomUUID(), tenantId, scope: 'TENANT' })
      .returning();
    const [permission] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.key, permissionKey));
    assert.ok(user && role && permission);
    const [member] = await db
      .insert(tenantMembers)
      .values({ tenantId, userId: user.id, status: 'ACTIVE' })
      .returning();
    assert.ok(member);
    await db.insert(rolePermissions).values({ roleId: role.id, permissionId: permission.id });
    await db.insert(tenantMemberRoles).values({ tenantId, roleId: role.id, memberId: member.id });
    if (permissionKey === 'member-addresses:read') {
      const [policy] = await db
        .insert(policies)
        .values({
          tenantId,
          name: `Private address ${randomUUID()}`,
          resource: 'addresses',
          action: 'read',
          effect: 'allow',
          conditions: { attribute: 'resource.memberId', operator: '$eq', value: 'actor.memberId' },
        })
        .returning();
      assert.ok(policy);
      await db.insert(rolePolicies).values({ tenantId, roleId: role.id, policyId: policy.id });
    }
    return { member, token: (await issueTokens(user)).accessToken };
  }
  const directory = await actor('members:read');
  const reader = await actor('member-addresses:read');
  await db.insert(addresses).values({
    ownerType: 'MEMBER',
    ownerId: reader.member.id,
    memberId: reader.member.id,
    tenantId,
    line1: 'Private address',
  });
  const app = express();
  app.use(express.json());
  app.use('/api/v1/addresses', addressRoutes);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/addresses/members/${reader.member.id}`;
  const headers = (token: string) => ({
    Authorization: `Bearer ${token}`,
    'x-tenant-id': tenantId,
    'x-bff-secret': env.BFF_SHARED_SECRET,
  });
  const call = (token: string, method = 'GET'): Promise<{ status: number; body: string }> =>
    new Promise((resolve, reject) => {
      const client = request(url, { method, headers: headers(token), agent: false }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
        response.on('error', reject);
      });
      client.on('error', reject);
      client.end();
    });
  try {
    const denied = await call(directory.token);
    assert.equal(denied.status, 403);
    assert.ok(!denied.body.includes('Private address'));
    const allowed = await call(reader.token);
    assert.equal(allowed.status, 200);
    assert.ok(allowed.body.includes('Private address'));
    const write = await call(reader.token, 'POST');
    assert.equal(write.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
