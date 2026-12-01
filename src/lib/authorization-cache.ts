import { randomUUID } from 'node:crypto';

import { logger } from '@/config/logger';
import { cacheRedis } from '@/config/redis';
import { AppError } from '@/lib/errors';

const versionKey = (scope: string) => `authz:ver:${scope}`;

async function getOrCreateCacheGeneration(scope: string): Promise<string> {
  const key = versionKey(scope);
  const existing = await cacheRedis.get(key);
  if (existing !== null) return existing;
  // A fresh nonce also prevents stale cache resurrection if a version key is evicted.
  await cacheRedis.set(key, randomUUID(), 'NX');
  const created = await cacheRedis.get(key);
  if (created === null) throw AppError.serviceUnavailable('Authorization cache unavailable');
  return created;
}

/** Reads must not fall back to an old authorization generation during Redis failure. */
export async function authorizationCacheKey(tenantId: string, key: string): Promise<string> {
  try {
    // Independent commands work across Redis Cluster hash slots.
    const [global, tenant] = await Promise.all([
      getOrCreateCacheGeneration('global'),
      getOrCreateCacheGeneration(tenantId),
    ]);
    return `authz:${global}:${tenant}:${key}`;
  } catch (err) {
    logger.error({ err, tenantId }, 'Authorization cache generation unavailable');
    throw AppError.serviceUnavailable('Authorization temporarily unavailable');
  }
}

/** Constant-time invalidation; old generations expire through the data cache TTL. */
export async function invalidateAuthorizationCache(tenantId?: string): Promise<void> {
  try {
    await cacheRedis.set(versionKey(tenantId ?? 'global'), randomUUID());
  } catch (err) {
    logger.error({ err, tenantId }, 'Authorization cache invalidation failed');
    throw AppError.serviceUnavailable('Authorization cache invalidation failed');
  }
}
