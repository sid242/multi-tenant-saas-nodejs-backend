import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';

import { env } from '@/config/env';
import { docsRouter } from '@/docs/index';
import { dynamicCorsOrigin } from '@/lib/cors';
import { requestContextMiddleware } from '@/lib/request-context';
import { basicAuth } from '@/middleware/basic-auth';
import { errorHandler, notFound } from '@/middleware/error';
import { httpLogger } from '@/middleware/http-logger';
import { maintenanceMiddleware } from '@/middleware/maintenance';
import { globalLimiter, whatsAppWebhookLimiter } from '@/middleware/rate-limit';
import { auditSupportActions } from '@/middleware/support';
import publicApiRouter from '@/modules/developers/public-api.routes';
import healthRoutes from '@/modules/health/health.routes';
import internalRoutes from '@/modules/internal/internal.routes';
import { ssoAuthRouter } from '@/modules/sso/sso.routes';
import * as whatsAppWebhookController from '@/modules/whatsapp/webhooks/whatsapp-webhook.controller';
import { metricsMiddleware, metricsRouter } from '@/observability/metrics';
import { bullBoardRouter } from '@/queues/bull-board';
import apiRoutes from '@/routes';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY); // correct client IP behind ALB/nginx (needed for rate limiting)

  app.use(requestContextMiddleware);
  app.use(httpLogger);
  app.use(metricsMiddleware);

  app.use('/health', healthRoutes);
  app.use('/metrics', metricsRouter);
  app.use('/internal', internalRoutes);

  // Interactive Swagger UI & OpenAPI spec (mounted before helmet: UI uses inline assets)
  app.use('/docs', docsRouter());

  // Queue dashboard (mounted before helmet: its UI uses inline assets). Off unless a password is set.
  if (env.BULL_BOARD_PASSWORD) {
    app.use('/admin/queues', basicAuth, bullBoardRouter('/admin/queues'));
  }

  app.use(helmet());
  app.use(cors({ origin: dynamicCorsOrigin, credentials: true }));
  app.use(compression());
  // SNS HTTPS subscriptions use text/plain for their JSON envelope.
  app.use(
    '/api/v1/email-templates/webhook/bounce',
    express.json({ type: 'text/plain', limit: '1mb' }),
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (req: express.Request, _res: express.Response, buf: Buffer) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(auditSupportActions);
  app.use(maintenanceMiddleware);

  // Dedicated WhatsApp Webhook Route mounted before globalLimiter with dedicated burst limiter (W9)
  const whatsAppWebhookRouter = express.Router();
  whatsAppWebhookRouter.get('/whatsapp', whatsAppWebhookController.verifyWebhook);
  whatsAppWebhookRouter.post('/whatsapp', whatsAppWebhookController.handleWebhook);
  app.use('/api/v1/webhooks', whatsAppWebhookLimiter, whatsAppWebhookRouter);

  app.use('/api/v1', globalLimiter, apiRoutes);
  app.use('/sso', globalLimiter, ssoAuthRouter);
  app.use('/v1', globalLimiter, publicApiRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
