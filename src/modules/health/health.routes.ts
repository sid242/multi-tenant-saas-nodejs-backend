import { sql } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';

import { db } from '@/config/db';
import { redis } from '@/config/redis';
import { state } from '@/lib/state';
import { queueConnection } from '@/queues/index';

const router = Router();

// Root health endpoint: quick status check for monitors/browsers hitting /health
router.get('/', (_req: Request, res: Response) => {
  if (state.shuttingDown) return res.status(503).json({ status: 'shutting_down' });
  return res.json({ status: 'ok' });
});

// Liveness: "is the process up?" (restart if not). No dependency checks here.
router.get('/live', (_req: Request, res: Response) => res.json({ status: 'ok' }));

const READINESS_CHECK_TIMEOUT_MS = 2000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Health check timed out')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// Readiness: "should the load balancer send traffic?" Flips to 503 during graceful shutdown.
router.get('/ready', async (_req: Request, res: Response) => {
  if (state.shuttingDown) return res.status(503).json({ status: 'shutting_down' });
  const [database, stateRedis, queueRedis] = await Promise.allSettled([
    withTimeout(db.execute(sql`SELECT 1`), READINESS_CHECK_TIMEOUT_MS),
    withTimeout(redis.ping(), READINESS_CHECK_TIMEOUT_MS),
    withTimeout(queueConnection.ping(), READINESS_CHECK_TIMEOUT_MS),
  ]);
  const ok =
    database.status === 'fulfilled' &&
    stateRedis.status === 'fulfilled' &&
    queueRedis.status === 'fulfilled';
  return res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    db: database.status,
    redis: stateRedis.status,
    queue: queueRedis.status,
  });
});

export default router;
