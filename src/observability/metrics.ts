import client from '@prometheus-io/client';
import { Router, type NextFunction, type Request, type Response } from 'express';

import { env } from '@/config/env';
import { extractInternalToken, isValidInternalSecret, safeSecretEqual } from '@/lib/internal-auth';
import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

client.collectDefaultMetrics(); // event loop lag, heap, GC, etc.

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});

/**
 * Handles metrics middleware.
 */
export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const routePath =
      req.route && typeof req.route === 'object' && 'path' in req.route
        ? String((req.route as { path?: unknown }).path ?? '')
        : '';
    const route = req.route ? `${req.baseUrl}${routePath}` : 'unmatched';
    end({ method: req.method, route, status: String(res.statusCode) });
  });
  next();
}

const platformMetricsGuard = requirePlatformPermission(PLATFORM_PERMISSIONS.HEALTH_READ);

export const metricsRouter = Router().get('/', async (req: Request, res: Response, next) => {
  try {
    const token = extractInternalToken(req);
    const hasTokenAuth =
      (Boolean(env.METRICS_BEARER_TOKEN) && safeSecretEqual(token, env.METRICS_BEARER_TOKEN)) ||
      isValidInternalSecret(token);

    if (!hasTokenAuth) {
      return void requirePlatformAuth(req, res, (authErr?: unknown) => {
        if (authErr) return next(authErr);
        platformMetricsGuard(req, res, async (permErr?: unknown) => {
          if (permErr) return next(permErr);
          try {
            res.set('Content-Type', client.register.contentType);
            res.end(await client.register.metrics());
          } catch (err) {
            next(err);
          }
        });
      });
    }

    res.set('Content-Type', client.register.contentType);
    res.end(await client.register.metrics());
  } catch (err) {
    next(err);
  }
});
