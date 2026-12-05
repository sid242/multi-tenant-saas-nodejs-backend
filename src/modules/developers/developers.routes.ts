import { Router } from 'express';

import { authLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';

import * as controller from './developers.controller';
import * as dto from './developers.dto';
import { DEVELOPERS_PERMISSIONS } from './developers.permissions';
import {
  requireApiKeyCreate,
  requireApiKeyGet,
  requireApiKeyRead,
  requireApiKeyRevoke,
  requireApiKeyRotate,
  requireWebhookCreate,
  requireWebhookDelete,
  requireWebhookGet,
  requireWebhookManage,
  requireWebhookRead,
  requireWebhookUpdate,
} from './developers.policy';

const router: Router = Router({ mergeParams: true });

router.use(requireAuth, requireTenant);

// ─── API Keys Routes ────────────────────────────────────────────────────────

router.get(
  '/api-keys',
  requirePermission(DEVELOPERS_PERMISSIONS.API_KEYS_READ),
  requireApiKeyRead,
  validate({ query: dto.listApiKeysQueryDto }),
  controller.listApiKeys,
);

router.post(
  '/api-keys',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.API_KEYS_MANAGE),
  validate({ body: dto.createApiKeyDto }),
  requireApiKeyCreate,
  controller.createApiKey,
);

router.get(
  '/api-keys/:keyId',
  requirePermission(DEVELOPERS_PERMISSIONS.API_KEYS_READ),
  validate({ params: dto.apiKeyIdParamDto }),
  requireApiKeyGet,
  controller.getApiKey,
);

router.post(
  '/api-keys/:keyId/rotate',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.API_KEYS_MANAGE),
  validate({ params: dto.apiKeyIdParamDto }),
  requireApiKeyRotate,
  controller.rotateApiKey,
);

router.delete(
  '/api-keys/:keyId',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.API_KEYS_MANAGE),
  validate({ params: dto.apiKeyIdParamDto }),
  requireApiKeyRevoke,
  controller.revokeApiKey,
);

// ─── Webhooks Routes ────────────────────────────────────────────────────────

router.get(
  '/webhooks',
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_READ),
  requireWebhookRead,
  controller.listWebhookEndpoints,
);

router.post(
  '/webhooks',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_MANAGE),
  validate({ body: dto.createWebhookEndpointDto }),
  requireWebhookCreate,
  controller.createWebhookEndpoint,
);

router.get(
  '/webhooks/:endpointId',
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_READ),
  validate({ params: dto.webhookEndpointIdParamDto }),
  requireWebhookGet,
  controller.getWebhookEndpoint,
);

router.patch(
  '/webhooks/:endpointId',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_MANAGE),
  validate({ params: dto.webhookEndpointIdParamDto, body: dto.updateWebhookEndpointDto }),
  requireWebhookUpdate,
  controller.updateWebhookEndpoint,
);

router.delete(
  '/webhooks/:endpointId',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_MANAGE),
  validate({ params: dto.webhookEndpointIdParamDto }),
  requireWebhookDelete,
  controller.deleteWebhookEndpoint,
);

router.post(
  '/webhooks/:endpointId/rotate-secret',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_MANAGE),
  validate({ params: dto.webhookEndpointIdParamDto }),
  requireWebhookManage,
  controller.rotateWebhookSecret,
);

router.get(
  '/webhooks/:endpointId/deliveries',
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_READ),
  validate({ params: dto.webhookEndpointIdParamDto, query: dto.listDeliveriesQueryDto }),
  requireWebhookGet,
  controller.listWebhookDeliveries,
);

router.post(
  '/webhooks/:endpointId/deliveries/:deliveryId/redeliver',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_MANAGE),
  validate({ params: dto.deliveryIdParamDto }),
  requireWebhookManage,
  controller.redeliverWebhook,
);

router.post(
  '/webhooks/:endpointId/test',
  authLimiter,
  requirePermission(DEVELOPERS_PERMISSIONS.WEBHOOKS_MANAGE),
  validate({ params: dto.webhookEndpointIdParamDto }),
  requireWebhookManage,
  controller.sendTestEvent,
);

export default router;
