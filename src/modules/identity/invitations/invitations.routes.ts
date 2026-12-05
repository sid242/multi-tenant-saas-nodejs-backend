import { Router } from 'express';

import { authLimiter } from '@/middleware/rate-limit';
import { blockInSupportSession } from '@/middleware/support';
import { validate } from '@/middleware/validate';
import { optionalAuth, requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';

import * as controller from './invitations.controller';
import * as dto from './invitations.dto';
import {
  requireInvitationCreate,
  requireInvitationRead,
  requireInvitationResend,
  requireInvitationRevoke,
} from './invitations.guard';

const router: Router = Router({ mergeParams: true });

// ==========================================
// Public Invitation Endpoints
// ==========================================
router.get(
  '/preview',
  optionalAuth,
  validate({ query: dto.previewInvitationQueryDto }),
  controller.previewInvitation,
);

router.post(
  '/accept',
  optionalAuth,
  authLimiter,
  validate({ body: dto.acceptInvitationDto }),
  controller.acceptInvitation,
);

// ==========================================
// Tenant-Scoped Invitation Management
// ==========================================
router.post(
  '/',
  requireAuth,
  requireTenant,
  blockInSupportSession('Member invitation'),
  requirePermission('members:invite'),
  validate({ body: dto.createInvitationDto }),
  requireInvitationCreate,
  controller.createInvitation,
);

router.get(
  '/',
  requireAuth,
  requireTenant,
  requirePermission('members:read'),
  requireInvitationRead,
  controller.listInvitations,
);

router.delete(
  '/:invId',
  requireAuth,
  requireTenant,
  requirePermission('members:invite'),
  requireInvitationRevoke,
  controller.revokeInvitation,
);

router.post(
  '/:invId/resend',
  requireAuth,
  requireTenant,
  requirePermission('members:invite'),
  requireInvitationResend,
  controller.resendInvitation,
);

export const invitationsRouter = router;
