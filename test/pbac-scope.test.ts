import assert from 'node:assert/strict';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import express from 'express';

import { closeDb } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { asyncHandler } from '@/lib/async-handler';
import { errorHandler } from '@/middleware/error';
import { requirePolicy } from '@/modules/access/pbac/context/pbac.middleware';
import { applyPolicyScope } from '@/modules/access/pbac/context/pbac.scope';
import { pbacService } from '@/modules/access/pbac/pbac.service';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

function request(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get(url, { agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
      });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
      response.on('error', reject);
    }).on('error', reject);
  });
}

test('list policy middleware blocks successful responses that omit scoping before leaking records', async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.tenant = {
      id: 'tenant',
      name: 'Workspace',
      slug: 'workspace',
      plan: 'PRO',
      status: 'ACTIVE',
    };
    req.user = { id: 'user' };
    req.membership = { id: 'member', roles: ['MEMBER'], roleIds: ['role'], status: 'ACTIVE' };
    next();
  });
  app.get('/forgotten', requirePolicy({ resource: 'leads', action: 'read' }), (_req, res) =>
    res.json({ secret: 'unscoped record' }),
  );
  app.get(
    '/scoped',
    requirePolicy({ resource: 'leads', action: 'read' }),
    asyncHandler(async (req, res) => {
      const result = await applyPolicyScope({
        req,
        resource: 'leads',
        action: 'read',
        columns: {},
      });
      assert.equal(result.hasDenyAll, true);
      res.json({ items: [] });
    }),
  );
  app.get(
    '/wrong-resource',
    requirePolicy({ resource: 'leads', action: 'read' }),
    asyncHandler(async (req, res) => {
      await applyPolicyScope({ req, resource: 'files', action: 'read', columns: {} });
      res.json({ secret: 'wrong scope' });
    }),
  );
  app.use(errorHandler);
  const original = pbacService.compileQueryScope;
  pbacService.compileQueryScope = async () => ({
    sqlClause: undefined,
    hasDenyAll: true,
    hasUnconditionalAllow: false,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const missing = await request(`${base}/forgotten`);
    assert.equal(missing.status, 500);
    assert.ok(!missing.body.includes('unscoped record'));
    const scoped = await request(`${base}/scoped`);
    assert.equal(scoped.status, 200);
    assert.deepEqual(JSON.parse(scoped.body), { items: [] });
    const wrong = await request(`${base}/wrong-resource`);
    assert.equal(wrong.status, 403);
    assert.ok(!wrong.body.includes('wrong scope'));
  } finally {
    pbacService.compileQueryScope = original;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
