import { randomUUID } from 'node:crypto';

import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { cacheRedis } from '@/config/redis';
import { sleep } from '@/lib/utils';

const PREFIX = 'cache:';
const RELEASE_LOCK_IF_OWNER =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end return 0';
const INCR_FIXED_WINDOW_LUA =
  'local c = redis.call("INCR", KEYS[1]); if c == 1 or redis.call("TTL", KEYS[1]) < 0 then redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1])) end; return c';

/**
 * Atomically increments a Redis fixed-window counter and guarantees a TTL is applied.
 */
export async function incrementFixedWindow(
  redisClient: {
    eval: (script: string, numkeys: number, ...args: string[]) => Promise<unknown>;
  },
  key: string,
  windowSeconds: number,
): Promise<number> {
  const result = await redisClient.eval(
    INCR_FIXED_WINDOW_LUA,
    1,
    key,
    String(Math.max(1, Math.floor(windowSeconds))),
  );
  return Number(result);
}

/**
 * Cache-aside helper on Redis.
 * - Fails OPEN: if Redis is down we log and hit the source of truth instead of erroring.
 * - wrap() has stampede protection (one caller rebuilds, others wait briefly).
 */
export const cache = {
  /**
   * Retrieves the target value.
   * @param key - Input parameter.
   */
  async get<T = unknown>(key: string): Promise<T | null> {
    try {
      const raw = await cacheRedis.get(PREFIX + key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch (err) {
      logger.warn({ err, key }, 'cache get failed');
      return null;
    }
  },

  /**
   * Sets the target value.
   * @param key - Input parameter.
   * @param value - Input parameter.
   * @param ttlSeconds - Input parameter.
   */
  async set(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
    try {
      await cacheRedis.set(PREFIX + key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      logger.warn({ err, key }, 'cache set failed');
    }
  },

  /**
   * Handles del.
   * @param keys - Input parameter.
   */
  async del(...keys: string[]): Promise<void> {
    if (!keys.length) return;
    try {
      await cacheRedis.del(keys.map((k) => PREFIX + k));
    } catch (err) {
      logger.warn({ err, keys }, 'cache del failed');
    }
  },

  /** Invalidate a group of keys, e.g. delByPrefix('users:list:'). Uses SCAN (never KEYS). */
  async delByPrefix(prefix: string): Promise<void> {
    try {
      const stream = cacheRedis.scanStream({ match: `${PREFIX}${prefix}*`, count: 200 });
      for await (const keys of stream) {
        if (keys.length) await cacheRedis.unlink(keys);
      }
    } catch (err) {
      logger.warn({ err, prefix }, 'cache delByPrefix failed');
    }
  },

  /**
   * Handles wrap.
   * @param key - Input parameter.
   * @param ttlSeconds - Input parameter.
   * @param loader - Input parameter.
   */
  async wrap<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    const hit = await this.get<T>(key);
    if (hit !== null) return hit;

    const lockKey = `${PREFIX}lock:${key}`;
    const lockToken = randomUUID();
    let locked = false;
    try {
      locked =
        (await cacheRedis.set(lockKey, lockToken, 'EX', env.CACHE_LOCK_TTL_SECONDS, 'NX')) === 'OK';
    } catch {
      /* redis down: just load */
    }

    if (!locked) {
      // Someone else is rebuilding; poll briefly, then fall through and load ourselves.
      for (let i = 0; i < 10; i++) {
        await sleep(100);
        const v = await this.get<T>(key);
        if (v !== null) return v;
      }
    }

    try {
      const fresh = await loader();
      if (fresh !== undefined && fresh !== null) await this.set(key, fresh, ttlSeconds);
      return fresh;
    } finally {
      // Never delete a replacement lock acquired after ours expired.
      if (locked)
        await cacheRedis.eval(RELEASE_LOCK_IF_OWNER, 1, lockKey, lockToken).catch(() => {});
    }
  },
};
