import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';

import { env } from '@/config/env';
import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { LOCALES_METADATA } from '@/lib/i18n';
import { AppResponse } from '@/lib/responses';
import { createDownloadUrl, extractPublicAssetKey } from '@/lib/s3';
import { validate } from '@/middleware/validate';
import groupRoutes from '@/modules/access/groups/groups.routes';
import { requireAuth } from '@/modules/access/guards/auth';
import { requireTenant } from '@/modules/access/guards/tenant';
import policiesRoutes from '@/modules/access/pbac/admin/policies.routes';
import { getMyCapabilities } from '@/modules/access/pbac/capabilities.service';
import rbacRoutes from '@/modules/access/rbac/rbac.routes';
import addressRoutes from '@/modules/addresses/addresses.routes';
import { platformMetricsRouter } from '@/modules/analytics/analytics.routes';
import announcementsRoutes from '@/modules/announcements/announcements.routes';
import * as billingController from '@/modules/billing/billing.controller';
import billingRoutes from '@/modules/billing/billing.routes';
import { blogAdminRouter, blogPublicRouter } from '@/modules/blog/blog.routes';
import { platformChatRouter, tenantChatRouter } from '@/modules/chat/chat.routes';
import { platformCouponRouter, tenantCouponRouter } from '@/modules/coupons/coupons.routes';
import developersRoutes from '@/modules/developers/developers.routes';
import emailTemplateRoutes from '@/modules/email-templates/email-templates.routes';
import platformEmailTemplatesRoutes from '@/modules/email-templates/platform-email-templates.routes';
import { faqAdminRouter, faqPublicRouter } from '@/modules/faqs/faqs.routes';
import featureFlagsRoutes from '@/modules/feature-flags/feature-flags.routes';
import fileRoutes from '@/modules/files/files.routes';
import geoRoutes from '@/modules/geo/geo.routes';
import authRoutes from '@/modules/identity/auth/auth.routes';
import { scimRouter } from '@/modules/identity/scim/scim.routes';
import { ssoAuthRouter } from '@/modules/identity/sso/sso.routes';
import userRoutes from '@/modules/identity/users/users.routes';
import internalRoutes from '@/modules/internal/internal.routes';
import leadsRoutes from '@/modules/leads/leads.routes';
import maintenanceRoutes from '@/modules/maintenance/maintenance.routes';
import notificationsRoutes, {
  platformPushRouter,
} from '@/modules/notifications/notifications.routes';
import {
  isModuleInstalled,
  optionalModuleKeys,
  optionalModules,
  type OptionalModuleKey,
} from '@/modules/optional-modules/registry';
import orgRoutes from '@/modules/organization/org.routes';
import platformRoutes from '@/modules/platform/platform.routes';
import platformTasksRoutes from '@/modules/platform/tasks/platform-tasks.routes';
import { consentRouter, platformPrivacyRouter } from '@/modules/privacy/privacy.routes';
import searchRoutes from '@/modules/search/search.routes';
import { feedbackRouter, platformSupportRouter } from '@/modules/support/support.routes';
import tenantTasksRoutes from '@/modules/tasks/tenant-tasks.routes';
import tenantRoutes from '@/modules/tenants/tenants.routes';
import * as whatsAppOtpController from '@/modules/whatsapp/controllers/whatsapp-otp.controller';
import platformWhatsAppRoutes from '@/modules/whatsapp/platform-whatsapp.routes';
import { sendOtpSchema, verifyOtpSchema } from '@/modules/whatsapp/validators/whatsapp.dto';
import * as whatsAppWebhookController from '@/modules/whatsapp/webhooks/whatsapp-webhook.controller';
import whatsAppRoutes from '@/modules/whatsapp/whatsapp.routes';

const router: Router = Router();
const optionalRouters = { leads: leadsRoutes } satisfies Record<OptionalModuleKey, Router>;
router.use('/auth/sso', ssoAuthRouter);
router.use('/auth', authRoutes);
router.use('/scim/v2', scimRouter);
router.use('/users', userRoutes);
router.get('/me/capabilities', requireAuth, requireTenant, getMyCapabilities);
router.use('/files', fileRoutes);
router.use('/tenants', tenantRoutes);
router.use('/groups', groupRoutes);
router.use('/org', orgRoutes);
router.use('/rbac', rbacRoutes);
router.use('/policies', policiesRoutes);
for (const key of optionalModuleKeys.filter(isModuleInstalled)) {
  router.use(optionalModules[key].mountPath, optionalRouters[key]);
}
router.use('/notifications', notificationsRoutes);
router.use('/search', searchRoutes);
router.use('/platform/blog', blogAdminRouter);
router.use('/public/blog', blogPublicRouter);
router.use('/platform/faqs', faqAdminRouter);
router.use('/public/faqs', faqPublicRouter);
router.use('/platform/tasks', platformTasksRoutes);
router.use('/platform', platformRoutes);
router.use('/tasks', tenantTasksRoutes);
router.use('/email-templates', emailTemplateRoutes);
router.use('/platform/coupons', platformCouponRouter);
router.use('/billing/coupons', tenantCouponRouter);
router.use('/billing', billingRoutes);
router.use('/plans', billingRoutes);
router.post('/webhooks/razorpay', billingController.handleBillingWebhook);
router.get('/webhooks/whatsapp', whatsAppWebhookController.verifyWebhook);
router.post('/webhooks/whatsapp', whatsAppWebhookController.handleWebhook);
const requireWhatsAppOtpEnabled = (_req: Request, _res: Response, next: NextFunction) => {
  if (!env.ENABLE_WHATSAPP_AUTH_OTP) {
    throw new AppError(
      503,
      'WhatsApp OTP authentication is currently disabled.',
      'WHATSAPP_OTP_DISABLED',
    );
  }
  next();
};

router.post(
  '/auth/whatsapp/send-otp',
  requireWhatsAppOtpEnabled,
  validate({ body: sendOtpSchema }),
  whatsAppOtpController.sendOtp,
);
router.post(
  '/auth/whatsapp/verify-otp',
  requireWhatsAppOtpEnabled,
  validate({ body: verifyOtpSchema }),
  whatsAppOtpController.verifyOtp,
);
router.use('/tenant/whatsapp', whatsAppRoutes);
router.use('/whatsapp', whatsAppRoutes);
router.use('/internal', internalRoutes);
router.use('/developers', developersRoutes);
router.use('/feature-flags', featureFlagsRoutes);
router.use('/announcements', announcementsRoutes);
router.use('/platform/maintenance', maintenanceRoutes);
router.use('/platform/privacy', platformPrivacyRouter);
router.use('/platform/metrics', platformMetricsRouter);
router.use('/platform/support', platformSupportRouter);
router.use('/platform/notifications/push', platformPushRouter);
router.use('/platform/chat', platformChatRouter);
router.use('/platform/email-templates', platformEmailTemplatesRoutes);
router.use('/platform/whatsapp', platformWhatsAppRoutes);
router.use('/chat', tenantChatRouter);
router.use('/consent', consentRouter);
router.use('/feedback', feedbackRouter);
router.use('/geo', geoRoutes);
router.use('/addresses', addressRoutes);
router.get('/public/plans', billingController.listPublicPlans);
router.get(
  '/public/assets',
  validate({ query: z.object({ key: z.string().trim().min(1).max(500) }) }),
  asyncHandler(async (req, res) => {
    const rawKey = (req.valid?.query as { key: string }).key;
    const key = extractPublicAssetKey(rawKey);
    if (!key) {
      throw AppError.notFound('Asset not found');
    }
    res.set('Cache-Control', 'no-store');
    return res.redirect(302, await createDownloadUrl(key, 300, { disposition: 'inline' }));
  }),
);
router.get('/meta/locales', (_req, res) => {
  return AppResponse.ok(Object.values(LOCALES_METADATA)).send(res);
});

export default router;
