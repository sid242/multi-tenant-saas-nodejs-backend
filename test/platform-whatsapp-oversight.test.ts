import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { createApp } from '@/app';
import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  platformPermissions,
  platformRolePermissions,
  platformRoles,
  platformStaff,
  tenants,
  whatsAppContacts,
  whatsAppConversations,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { issueStaffToken } from '@/modules/platform/identity/staff-tokens';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
});

test('platform WhatsApp oversight enforces staff permissions, pagination and workspace filters with safe projections', async (t) => {
  const suffix = randomUUID();
  const roleIds = [randomUUID(), randomUUID()];
  const staffIds = [randomUUID(), randomUUID()];
  const tenantIds = [randomUUID(), randomUUID()];
  await db
    .insert(platformRoles)
    .values(
      roleIds.map((id, index) => ({ id, key: `wa-${suffix}-${index}`, name: `WA test ${index}` })),
    );
  t.after(async () => {
    await db.delete(platformStaff).where(inArray(platformStaff.id, staffIds));
    await db.delete(platformRoles).where(inArray(platformRoles.id, roleIds));
    await db.delete(tenants).where(inArray(tenants.id, tenantIds));
  });
  const [permission] = await db
    .select()
    .from(platformPermissions)
    .where(eq(platformPermissions.key, 'platform_whatsapp:read'));
  assert.ok(permission, 'bootstrap must seed WhatsApp permission');
  await db
    .insert(platformRolePermissions)
    .values({ roleId: roleIds[0]!, permissionId: permission.id });
  const staff = await db
    .insert(platformStaff)
    .values(
      staffIds.map((id, index) => ({
        id,
        roleId: roleIds[index]!,
        email: `wa-${suffix}-${index}@example.test`,
        displayName: 'WA fixture',
        passwordHash: 'unused-fixture-hash',
        status: 'ACTIVE' as const,
        twoFactorEnabledAt: new Date(),
      })),
    )
    .returning();
  const reader = staff[0]!;
  const denied = staff[1]!;
  const readerToken = await issueStaffToken(reader, `wa-${suffix}-0`);
  const deniedToken = await issueStaffToken(denied, `wa-${suffix}-1`);
  await db.insert(tenants).values(
    tenantIds.map((id, index) => ({
      id,
      name: `WA ${suffix} ${index}`,
      slug: `wa-${suffix}-${index}`,
      status: 'ACTIVE' as const,
      twoFactorEnabledAt: new Date(),
    })),
  );
  for (const tenantId of tenantIds) {
    await withTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .insert(whatsAppContacts)
        .values({ tenantId, phoneNumber: '+15550000001', displayName: 'Public name' })
        .returning();
      assert.ok(contact);
      await tx.insert(whatsAppConversations).values({
        tenantId,
        phoneNumberId: 'fixture-number',
        contactId: contact.id,
        unreadCount: 2,
      });
    });
  }
  const server = createServer(createApp());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const root = `http://127.0.0.1:${address.port}/api/v1/platform/whatsapp/tenants`;
  const listSchema = z.object({
    data: z.object({
      items: z.array(z.object({ tenantId: z.string(), id: z.string() }).passthrough()),
      total: z.number(),
      page: z.number(),
      limit: z.number(),
    }),
  });
  for (const resource of ['contacts', 'conversations', 'campaigns']) {
    assert.equal((await fetch(`${root}/${resource}`)).status, 401);
    assert.equal(
      (await fetch(`${root}/${resource}`, { headers: { authorization: `Bearer ${deniedToken}` } }))
        .status,
      403,
    );
    const headers = { authorization: `Bearer ${readerToken}` };
    const response = await fetch(`${root}/${resource}?tenantId=${tenantIds[0]}&limit=1`, {
      headers,
    });
    assert.equal(response.status, 200);
    const body = listSchema.parse(await response.json());
    assert.equal(body.data.limit, 1);
    assert.equal(body.data.total, resource === 'campaigns' ? 0 : 1);
    assert.ok(body.data.items.every((item) => item.tenantId === tenantIds[0]));
    for (const item of body.data.items) {
      assert.equal('encryptedAccessToken' in item, false);
      assert.equal('body' in item, false);
      assert.equal('assignedStaffId' in item, false);
    }
    const empty = await fetch(`${root}/${resource}?search=nonexistent-${suffix}`, { headers });
    assert.equal(listSchema.parse(await empty.json()).data.total, 0);
    const page = await fetch(`${root}/${resource}?tenantId=${tenantIds[0]}&limit=1&page=2`, {
      headers,
    });
    assert.equal(listSchema.parse(await page.json()).data.items.length, 0);
    assert.equal((await fetch(`${root}/${resource}?limit=101`, { headers })).status, 400);
  }
});
