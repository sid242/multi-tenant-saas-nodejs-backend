import { Router } from 'express';

import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import {
  createEmailTemplateDto,
  templateIdAndVersionParamDto,
  templateIdParamDto,
  testSendEmailTemplateDto,
  updateEmailTemplateDto,
} from './email-templates.dto';
import * as controller from './platform-email-templates.controller';
import {
  platformListDeliveryLogsQueryDto,
  platformListEmailTemplatesQueryDto,
  tenantIdOnlyParamsDto,
  tenantScopedTemplateParamsDto,
} from './platform-email-templates.service';

const router = Router();

router.use(requirePlatformAuth);

// Cross-tenant oversight routes (before /:id to avoid param shadowing)
router.get(
  '/tenants',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ),
  validate({ query: platformListEmailTemplatesQueryDto }),
  controller.listCrossTenantTemplates,
);

router.get(
  '/tenants/delivery-logs',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ),
  validate({ query: platformListDeliveryLogsQueryDto }),
  controller.listCrossTenantDeliveryLogs,
);

router.post(
  '/tenants/:tenantId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: tenantIdOnlyParamsDto, body: createEmailTemplateDto }),
  controller.createCrossTenantTemplate,
);

router.patch(
  '/tenants/:tenantId/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: tenantScopedTemplateParamsDto, body: updateEmailTemplateDto }),
  controller.updateCrossTenantTemplate,
);

router.delete(
  '/tenants/:tenantId/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: tenantScopedTemplateParamsDto }),
  controller.deleteCrossTenantTemplate,
);

router.post(
  '/tenants/:tenantId/:id/test-send',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: tenantScopedTemplateParamsDto, body: testSendEmailTemplateDto }),
  controller.testSendCrossTenantTemplate,
);

// Platform-owned email templates & delivery logs
router.get(
  '/delivery-logs',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ),
  validate({ query: platformListDeliveryLogsQueryDto }),
  controller.listPlatformDeliveryLogs,
);

router.get(
  '/',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ),
  validate({ query: platformListEmailTemplatesQueryDto }),
  controller.listPlatformTemplates,
);

router.post(
  '/',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ body: createEmailTemplateDto }),
  controller.createPlatformTemplate,
);

router.get(
  '/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ),
  validate({ params: templateIdParamDto }),
  controller.getPlatformTemplate,
);

router.patch(
  '/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: templateIdParamDto, body: updateEmailTemplateDto }),
  controller.updatePlatformTemplate,
);

router.delete(
  '/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: templateIdParamDto }),
  controller.deletePlatformTemplate,
);

router.get(
  '/:id/versions',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ),
  validate({ params: templateIdParamDto }),
  controller.listPlatformTemplateVersions,
);

router.post(
  '/:id/versions/:version/rollback',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: templateIdAndVersionParamDto }),
  controller.rollbackPlatformTemplateVersion,
);

router.post(
  '/:id/test-send',
  requirePlatformPermission(PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE),
  validate({ params: templateIdParamDto, body: testSendEmailTemplateDto }),
  controller.testSendPlatformTemplate,
);

export default router;
