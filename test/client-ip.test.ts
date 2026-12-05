import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { Request, Response } from 'express';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients } from '@/config/redis';
import { apiKeys, tenants } from '@/db/schema';
import { getClientIp, isIpAllowed, isValidIpRange } from '@/lib/client-ip';
import { requireApiKey } from '@/modules/access/guards/api-key';
import { createApiKeyDto } from '@/modules/developers/developers.dto';
import { createScimTokenDto } from '@/modules/identity/sso/sso.dto';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('untrusted forwarding headers cannot override the resolved client IP', () => {
  const req = {
    ip: '::ffff:192.0.2.10',
    headers: { 'x-forwarded-for': '198.51.100.9', 'x-client-ip': '198.51.100.9' },
  } as unknown as Request;
  assert.equal(getClientIp(req), '192.0.2.10');
  req.headers['x-bff-secret'] = 'invalid';
  assert.equal(getClientIp(req), '192.0.2.10');
  req.headers['x-bff-secret'] = env.BFF_SHARED_SECRET;
  assert.equal(getClientIp(req), '198.51.100.9');
  req.headers['x-client-ip'] = 'invalid';
  assert.equal(getClientIp(req), '192.0.2.10');
});

test('IP ranges support CIDR, canonical IPv6 and mapped IPv4 while malformed entries fail closed', () => {
  assert.ok(isIpAllowed('192.0.2.10', ['192.0.2.0/24']));
  assert.ok(isIpAllowed('::ffff:192.0.2.10', ['192.0.2.10']));
  assert.ok(isIpAllowed('2001:db8::1', ['2001:0db8:0000:0000:0000:0000:0000:0001']));
  assert.ok(isIpAllowed('2001:db8:1::1', ['2001:db8::/32']));
  assert.equal(isIpAllowed('2001:db9::1', ['2001:db8::/32']), false);
  assert.equal(isIpAllowed('198.51.100.9', ['192.0.2.0/24', '*', 'invalid']), false);
  for (const value of ['192.0.2.1/33', '2001:db8::/129', '127.1', 'invalid', '*', '192.0.2.1/'])
    assert.equal(isValidIpRange(value), false);
  assert.equal(
    createApiKeyDto.safeParse({ name: 'test', scopes: ['files:read'], allowedIps: ['*'] }).success,
    false,
  );
  assert.equal(
    createScimTokenDto.safeParse({ name: 'test', allowedIps: ['2001:db8::/32'] }).success,
    true,
  );
});

test('an API key cannot bypass its allowlist using forged forwarding headers', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'IP fixture', slug: `ip-${randomUUID()}` })
    .returning();
  assert.ok(tenant);
  const token = `sk_live_${randomUUID()}`;
  await db.insert(apiKeys).values({
    tenantId: tenant.id,
    name: 'IP fixture',
    prefix: token.slice(0, 8),
    keyHash: createHash('sha256').update(token).digest('hex'),
    scopes: ['files:read'],
    allowedIps: ['192.0.2.0/24'],
  });
  const req = {
    ip: '198.51.100.9',
    headers: {
      authorization: `Bearer ${token}`,
      'x-forwarded-for': '192.0.2.10',
      'x-client-ip': '192.0.2.10',
    },
  } as unknown as Request;
  let error: unknown;
  await requireApiKey(req, {} as Response, (value) => {
    error = value;
  });
  assert.ok(error instanceof Error && 'status' in error && error.status === 403);
  assert.equal(req.apiKey, undefined);
});
