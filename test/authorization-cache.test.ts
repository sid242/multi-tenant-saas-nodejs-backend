import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';

import { cacheRedis, closeRedisClients } from '@/config/redis';
import { authorizationCacheKey, invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { cache } from '@/lib/cache';

after(async () => {
  await closeRedisClients();
});

test('tenant and global generation changes make cached grants unreachable without scanning', async (t) => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const firstA = await authorizationCacheKey(tenantA, 'member');
  const firstB = await authorizationCacheKey(tenantB, 'member');
  await cache.set(firstA, { permissions: ['sensitive:read'] }, 30);
  const scan = t.mock.method(cacheRedis, 'scanStream', () => {
    throw new Error('Authorization invalidation must never scan');
  });
  await invalidateAuthorizationCache(tenantA);
  const nextA = await authorizationCacheKey(tenantA, 'member');
  assert.notEqual(nextA, firstA);
  assert.equal(await cache.get(nextA), null);
  assert.equal(await authorizationCacheKey(tenantB, 'member'), firstB);
  await invalidateAuthorizationCache();
  assert.notEqual(await authorizationCacheKey(tenantA, 'member'), nextA);
  assert.notEqual(await authorizationCacheKey(tenantB, 'member'), firstB);
  assert.equal(scan.mock.callCount(), 0);
});

test('lost generation keys cannot resurrect an earlier cached grant', async () => {
  const tenantId = randomUUID();
  const original = await authorizationCacheKey(tenantId, 'member');
  await cacheRedis.del(`authz:ver:${tenantId}`);
  assert.notEqual(await authorizationCacheKey(tenantId, 'member'), original);
});

test('Redis read and invalidation failures are reported rather than accepting stale grants', async (t) => {
  const get = t.mock.method(cacheRedis, 'get', async () => {
    throw new Error('Test Redis unavailable');
  });
  await assert.rejects(authorizationCacheKey(randomUUID(), 'member'), {
    code: 'SERVICE_UNAVAILABLE',
  });
  get.mock.restore();
  t.mock.method(cacheRedis, 'set', async () => {
    throw new Error('Test Redis unavailable');
  });
  await assert.rejects(invalidateAuthorizationCache(randomUUID()), { code: 'SERVICE_UNAVAILABLE' });
});
