import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { after, before, test } from 'node:test';
import express from 'express';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { apiKeys, tenantMembers, tenants, users } from '@/db/schema';
import { currentTenantCtx } from '@/db/tenancy/context';
import { errorHandler } from '@/middleware/error';
import router from '@/modules/developers/public-api.routes';
import { withPublicApiTenant } from '@/modules/developers/public-api.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

function request(
  path: string,
  authenticated = false,
): Promise<{ status: number; json: () => unknown }> {
  return new Promise((resolve, reject) => {
    get(
      `${base}${path}`,
      { agent: false, headers: authenticated ? { authorization: `Bearer ${token}` } : {} },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 500,
            json: (): unknown => JSON.parse(Buffer.concat(chunks).toString('utf8')),
          }),
        );
        response.on('error', reject);
      },
    ).on('error', reject);
  });
}

const token = `sk_live_${randomUUID()}`;
let base: string;
let tenantA: string;
let memberA: string;
let memberB: string;
const app = express();
app.use('/v1', router);
app.use(errorHandler);
const server = createServer(app);
before(async () => {
  const [a, b] = await db
    .insert(tenants)
    .values([
      { name: 'Public A', slug: `public-a-${randomUUID()}`, status: 'ACTIVE' },
      { name: 'Public B', slug: `public-b-${randomUUID()}`, status: 'ACTIVE' },
    ])
    .returning();
  assert.ok(a && b);
  tenantA = a.id;
  const [user] = await db
    .insert(users)
    .values({
      email: `public-${randomUUID()}@example.org`,
      firstName: 'Directory',
      lastName: 'User',
    })
    .returning();
  assert.ok(user);
  const [first, second] = await db
    .insert(tenantMembers)
    .values([
      {
        tenantId: a.id,
        userId: user.id,
        status: 'ACTIVE',
        phone: 'private-phone',
        employmentType: 'private-contract',
      },
      { tenantId: b.id, userId: user.id, status: 'ACTIVE' },
    ])
    .returning();
  assert.ok(first && second);
  memberA = first.id;
  memberB = second.id;
  await db.insert(apiKeys).values({
    tenantId: a.id,
    name: 'Public fixture',
    prefix: token.slice(0, 16),
    keyHash: createHash('sha256').update(token).digest('hex'),
    scopes: ['members:read', 'files:read'],
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}`;
});
after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
});

test('authenticated public directory is scoped, commits before returning and omits private profile fields', async () => {
  const response = await request('/v1/members', true);
  assert.equal(response.status, 200);
  const body = z
    .object({ data: z.array(z.object({ id: z.string() }).passthrough()) })
    .parse(await response.json());
  assert.deepEqual(
    body.data.map((item) => item.id),
    [memberA],
  );
  assert.equal(JSON.stringify(body).includes('private-phone'), false);
  assert.equal(JSON.stringify(body).includes('private-contract'), false);
  assert.equal(currentTenantCtx(), undefined);
  // Even an accidentally unfiltered query is constrained by PostgreSQL RLS.
  const visible = await withPublicApiTenant(tenantA, async (tx) =>
    tx.select({ id: tenantMembers.id }).from(tenantMembers),
  );
  assert.ok(visible.some((item: { id: string }) => item.id === memberA));
  assert.equal(
    visible.some((item: { id: string }) => item.id === memberB),
    false,
  );
});

test('public API rejects missing credentials and invalid pagination', async () => {
  const missing = await request('/v1/members');
  assert.equal(missing.status, 401);
  const invalid = await request('/v1/files?page=NaN', true);
  assert.equal(invalid.status, 400);
});
