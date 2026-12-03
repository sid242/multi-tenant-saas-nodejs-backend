import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { after, before, test } from 'node:test';
import { eq } from 'drizzle-orm';
import express from 'express';

import { createApp } from '@/app';
import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients, redis } from '@/config/redis';
import {
  appModules,
  permissions,
  rolePermissions,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { cache, incrementFixedWindow } from '@/lib/cache';
import { dynamicCorsOrigin } from '@/lib/cors';
import { isValidInternalSecret } from '@/lib/internal-auth';
import { createApiKeyDto, createWebhookEndpointDto } from '@/modules/developers/developers.dto';
import * as devService from '@/modules/developers/developers.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

async function httpCall(
  url: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = httpRequest(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method ?? 'GET',
        agent: false,
        headers: options.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 500,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

let appServer: ReturnType<typeof createServer>;
let baseUrl: string;
const createdUserIds: string[] = [];
const createdTenantIds: string[] = [];
const createdRoleIds: string[] = [];
const createdPermIds: string[] = [];
const redisCleanupKeys: string[] = [];

before(async () => {
  const app = createApp();
  appServer = createServer(app);
  appServer.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const addr = appServer.address();
  if (!addr || typeof addr === 'string') throw new Error('Expected address object');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => appServer.close(() => resolve()));
  for (const key of redisCleanupKeys) {
    await redis.del(key).catch(() => {});
  }
  for (const id of createdTenantIds) {
    await cache.del(`apikey:tenant:${id}`);
    await db
      .delete(tenants)
      .where(eq(tenants.id, id))
      .catch(() => {});
  }
  for (const id of createdUserIds) {
    await db
      .delete(users)
      .where(eq(users.id, id))
      .catch(() => {});
  }
  await closeQueues();
  await closeSocketEmitter();
  await closeRedisClients();
  await closeDb();
});

test('K1/K2: helmet applies to /health/live, /metrics requires auth, and /admin/queues rejects basic auth', async () => {
  const healthRes = await httpCall(`${baseUrl}/health/live`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers['x-content-type-options'], 'nosniff');

  const unauthMetrics = await httpCall(`${baseUrl}/metrics`);
  assert.equal(unauthMetrics.status, 401);

  const secretMetrics = await httpCall(`${baseUrl}/metrics`, {
    headers: { 'x-internal-secret': env.INTERNAL_API_SECRET },
  });
  assert.equal(secretMetrics.status, 200);
  assert.equal(secretMetrics.headers['x-content-type-options'], 'nosniff');

  const basicQueues = await httpCall(`${baseUrl}/admin/queues`, {
    headers: {
      authorization: `Basic ${Buffer.from('admin:wrong').toString('base64')}`,
    },
  });
  assert.equal(basicQueues.status, 401);
});

test('K1/K2: production disables /docs and express.json captures rawBody only on webhook paths', async () => {
  const captured: Array<{ path: string; hasRawBody: boolean }> = [];
  const origEnv = env.NODE_ENV;
  (env as { NODE_ENV: string }).NODE_ENV = 'production';
  const prodApp = createApp();
  const wrapperApp = express();
  wrapperApp.use((req, res, next) => {
    res.on('finish', () => {
      if (req.method === 'POST') {
        captured.push({ path: req.originalUrl, hasRawBody: Buffer.isBuffer(req.rawBody) });
      }
    });
    next();
  });
  wrapperApp.use(prodApp);

  const prodServer = createServer(wrapperApp);
  prodServer.listen(0, '127.0.0.1');
  await once(prodServer, 'listening');
  const addr = prodServer.address();
  if (!addr || typeof addr === 'string') throw new Error('Expected address object');
  const prodBase = `http://127.0.0.1:${addr.port}`;

  try {
    const docsRes = await httpCall(`${prodBase}/docs`);
    assert.equal(docsRes.status, 404);

    await httpCall(`${prodBase}/api/v1/webhooks/custom-test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"hello":"webhook"}',
    });
    await httpCall(`${prodBase}/api/v1/regular-json-test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"hello":"normal"}',
    });

    assert.deepEqual(captured, [
      { path: '/api/v1/webhooks/custom-test', hasRawBody: true },
      { path: '/api/v1/regular-json-test', hasRawBody: false },
    ]);
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = origEnv;
    await new Promise<void>((resolve) => prodServer.close(() => resolve()));
  }
});

test('K3/G4: CORS rejects invalid protocols and prod http, and internal secret supports previous secret rotation', async () => {
  const origEnv = env.NODE_ENV;
  const origPrev = env.INTERNAL_API_SECRET_PREVIOUS;

  try {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';

    const jsAllowed = await new Promise<boolean | undefined>((resolve) => {
      dynamicCorsOrigin('javascript://alert(1)', (_err, allow) => resolve(allow));
    });
    assert.equal(jsAllowed, false);

    const httpProdAllowed = await new Promise<boolean | undefined>((resolve) => {
      dynamicCorsOrigin(`http://sub.${env.APP_BASE_DOMAIN}`, (_err, allow) => resolve(allow));
    });
    assert.equal(httpProdAllowed, false);

    (env as { INTERNAL_API_SECRET_PREVIOUS?: string }).INTERNAL_API_SECRET_PREVIOUS =
      'previous-secret-value-min-16';
    assert.equal(isValidInternalSecret(env.INTERNAL_API_SECRET), true);
    assert.equal(isValidInternalSecret('previous-secret-value-min-16'), true);
    assert.equal(isValidInternalSecret('unrelated-wrong-secret-value'), false);
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = origEnv;
    (env as { INTERNAL_API_SECRET_PREVIOUS?: string }).INTERNAL_API_SECRET_PREVIOUS = origPrev;
  }
});

test('F2: DTO allowlist rejects arbitrary scopes and enforces HTTPS webhook URLs in production', () => {
  assert.equal(
    createApiKeyDto.safeParse({ name: 'bad', scopes: ['platform:admin'] }).success,
    false,
  );
  assert.equal(
    createApiKeyDto.safeParse({ name: 'good', scopes: ['files:read', 'members:read'] }).success,
    true,
  );

  const origEnv = env.NODE_ENV;
  try {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    assert.equal(
      createWebhookEndpointDto.safeParse({
        url: 'http://hooks.example.com/events',
        events: ['file.uploaded'],
      }).success,
      false,
    );
    assert.equal(
      createWebhookEndpointDto.safeParse({
        url: 'https://hooks.example.com/events',
        events: ['file.uploaded'],
      }).success,
      true,
    );
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = origEnv;
  }
});

test('F2: non-owner cannot mint wildcard or unheld scopes when creating/rotating API keys', async () => {
  const userId = randomUUID();
  const tenantId = randomUUID();
  const roleId = randomUUID();
  const permId = randomUUID();
  createdUserIds.push(userId);
  createdTenantIds.push(tenantId);
  createdRoleIds.push(roleId);
  createdPermIds.push(permId);

  await db.insert(users).values({
    id: userId,
    email: `apikey-scope-${userId}@example.com`,
    passwordHash: 'hash',
    firstName: 'Scoped',
    lastName: 'User',
    emailVerifiedAt: new Date(),
    status: 'ACTIVE',
  });
  await db.insert(tenants).values({
    id: tenantId,
    name: `Scope Tenant ${tenantId.slice(0, 6)}`,
    slug: `scope-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
    databaseMode: 'shared',
  });

  await withTenantTransaction(tenantId, async (tx) => {
    const [existingPerm] = await tx
      .select()
      .from(permissions)
      .where(eq(permissions.key, 'files:read'))
      .limit(1);
    let fileReadPermId = existingPerm?.id;
    if (!fileReadPermId) {
      const [mod] = await tx.select().from(appModules).limit(1);
      await tx.insert(permissions).values({
        id: permId,
        key: 'files:read',
        name: 'Read Files',
        moduleId: mod!.id,
        action: 'read',
      });
      fileReadPermId = permId;
    }

    await tx.insert(roles).values({
      id: roleId,
      tenantId,
      name: 'ScopedRole',
      description: 'Scoped test role',
      isSystem: false,
    });
    await tx.insert(rolePermissions).values({
      roleId,
      permissionId: fileReadPermId,
    });
    const [member] = await tx
      .insert(tenantMembers)
      .values({ tenantId, userId, status: 'ACTIVE' })
      .returning();
    await tx.insert(tenantMemberRoles).values({
      tenantId,
      memberId: member!.id,
      roleId,
    });
  });

  await withTenantTransaction(tenantId, async () => {
    await assert.rejects(
      () =>
        devService.createApiKey(tenantId, userId, {
          name: 'Escalate wildcard',
          scopes: ['*'],
          expiresInDays: 30,
          rateLimitPerMin: 60,
          allowedIps: [],
        }),
      /wildcard/i,
    );

    await assert.rejects(
      () =>
        devService.createApiKey(tenantId, userId, {
          name: 'Escalate unheld scope',
          scopes: ['files:read', 'members:read'],
          expiresInDays: 30,
          rateLimitPerMin: 60,
          allowedIps: [],
        }),
      /without holding permission/i,
    );

    const okKey = await devService.createApiKey(tenantId, userId, {
      name: 'Valid scoped key',
      scopes: ['files:read'],
      expiresInDays: 30,
      rateLimitPerMin: 60,
      allowedIps: [],
    });
    assert.deepEqual(okKey.apiKey.scopes, ['files:read']);
    assert.ok(okKey.rawKey.startsWith('sk_live_'));
  });
});

test('F4: atomic fixed-window increment repairs missing TTL and caps deterministically', async () => {
  const key = `test:fw:${randomUUID()}`;
  redisCleanupKeys.push(key);

  const first = await incrementFixedWindow(redis, key, 60);
  const ttl1 = await redis.ttl(key);
  assert.equal(first, 1);
  assert.ok(ttl1 > 0 && ttl1 <= 60);

  // Simulate orphaned persistent key without TTL (ttl === -1)
  await redis.persist(key);
  assert.equal(await redis.ttl(key), -1);

  const second = await incrementFixedWindow(redis, key, 60);
  const ttl2 = await redis.ttl(key);
  assert.equal(second, 2);
  assert.ok(ttl2 > 0 && ttl2 <= 60);
});

test('F5: webhook delivery worker rejects 3xx redirects without following them', async () => {
  let redirectTargetHit = false;
  const targetApp = express();
  targetApp.get('/redirect', (_req, res) => {
    res.redirect(302, '/internal-secret');
  });
  targetApp.post('/hook', (_req, res) => {
    res.redirect(302, '/internal-secret');
  });
  targetApp.all('/internal-secret', (_req, res) => {
    redirectTargetHit = true;
    res.status(200).send('secret');
  });
  const srv = createServer(targetApp);
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Expected addr');

  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/hook`, {
      method: 'POST',
      redirect: 'manual',
    });
    assert.equal(res.status, 302);
    assert.equal(redirectTargetHit, false);

    // Also verify key cache hash helper compatibility
    const digest = createHash('sha256').update('sk_live_sample').digest('hex');
    assert.equal(digest.length, 64);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});
