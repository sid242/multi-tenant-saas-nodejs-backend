import { Router } from 'express';

import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

import * as onboardingController from './onboarding.controller';
import { updateOnboardingStepDto } from './onboarding.dto';
import { ONBOARDING_PERMISSIONS } from './onboarding.permissions';

export const onboardingRouter = Router({ mergeParams: true });

onboardingRouter.use(requireAuth, requireTenant);

onboardingRouter.get(
  '/',
  requirePermission(ONBOARDING_PERMISSIONS.ONBOARDING_READ),
  requireResourcePolicy({
    resource: 'onboarding',
    action: 'read',
    getTargetResource: (req) => ({ tenantId: req.tenant!.id }),
  }),
  onboardingController.getOnboardingOverview,
);

onboardingRouter.patch(
  '/steps/:stepKey',
  requirePermission(ONBOARDING_PERMISSIONS.ONBOARDING_UPDATE),
  validate({ body: updateOnboardingStepDto }),
  requireResourcePolicy({
    resource: 'onboarding',
    action: 'update',
    getTargetResource: (req) => ({
      tenantId: req.tenant!.id,
      stepKey: String(req.params.stepKey),
      status: (req.valid?.body as { status?: string } | undefined)?.status ?? 'COMPLETED',
    }),
  }),
  onboardingController.updateStepProgress,
);

onboardingRouter.post(
  '/steps/:stepKey/skip',
  requirePermission(ONBOARDING_PERMISSIONS.ONBOARDING_UPDATE),
  requireResourcePolicy({
    resource: 'onboarding',
    action: 'update',
    getTargetResource: (req) => ({
      tenantId: req.tenant!.id,
      stepKey: String(req.params.stepKey),
      status: 'SKIPPED',
    }),
  }),
  onboardingController.skipStep,
);
