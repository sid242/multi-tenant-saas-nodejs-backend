import { Router } from 'express';

import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import * as controller from './controllers/platform-whatsapp.controller';
import {
  addPlatformPhoneNumberSchema,
  connectPlatformWhatsAppSchema,
  createPlatformWhatsAppTemplateSchema,
  idParamSchema,
  platformWhatsAppQuerySchema,
  sendPlatformWhatsAppMessageSchema,
  tenantIdParamSchema,
} from './services/platform-whatsapp.service';

const router = Router();

router.use(requirePlatformAuth);

// Platform-owned WhatsApp Business Account & Phone Numbers
router.get(
  '/account',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  controller.getPlatformAccount,
);
router.post(
  '/account/connect',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  validate({ body: connectPlatformWhatsAppSchema }),
  controller.connectPlatformAccount,
);
router.post(
  '/account/disconnect',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  controller.disconnectPlatformAccount,
);

router.get(
  '/phone-numbers',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  controller.listPlatformPhoneNumbers,
);
router.post(
  '/phone-numbers',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  validate({ body: addPlatformPhoneNumberSchema }),
  controller.addPlatformPhoneNumber,
);

// Platform-owned WhatsApp Templates & Messages
router.get(
  '/templates',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listPlatformTemplates,
);
router.post(
  '/templates',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  validate({ body: createPlatformWhatsAppTemplateSchema }),
  controller.createPlatformTemplate,
);
router.delete(
  '/templates/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  validate({ params: idParamSchema }),
  controller.deletePlatformTemplate,
);

router.get(
  '/messages',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listPlatformMessages,
);
router.post(
  '/messages/send',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  validate({ body: sendPlatformWhatsAppMessageSchema }),
  controller.sendPlatformMessage,
);

// Cross-tenant WhatsApp Business oversight
for (const resource of ['conversations', 'campaigns', 'contacts'] as const) {
  router.get(
    `/tenants/${resource}`,
    requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
    validate({ query: platformWhatsAppQuerySchema }),
    controller.listCrossTenantOperations(resource),
  );
}

router.get(
  '/tenants/accounts',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listCrossTenantAccounts,
);
router.post(
  '/tenants/:tenantId/disconnect',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_MANAGE),
  validate({ params: tenantIdParamSchema }),
  controller.disconnectCrossTenantAccount,
);
router.get(
  '/tenants/phone-numbers',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listCrossTenantPhoneNumbers,
);
router.get(
  '/tenants/templates',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listCrossTenantTemplates,
);
router.get(
  '/tenants/messages',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listCrossTenantMessages,
);
router.get(
  '/tenants/usage',
  requirePlatformPermission(PLATFORM_PERMISSIONS.WHATSAPP_READ),
  validate({ query: platformWhatsAppQuerySchema }),
  controller.listCrossTenantUsage,
);

export default router;
