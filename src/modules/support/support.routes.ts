import { Router } from 'express';

import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { ONBOARDING_PERMISSIONS } from '@/modules/onboarding/onboarding.permissions';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import * as supportController from './support.controller';
import {
  addTicketMessageDto,
  createFeedbackDto,
  createTicketDto,
  updateTicketDto,
} from './support.dto';
import {
  requireSupportTicketCreate,
  requireSupportTicketGet,
  requireSupportTicketRead,
  requireSupportTicketReply,
  requireSupportTicketUpdate,
} from './support.policy';

// ─── Tenant Support Router ───────────────────────────────────────────────────

export const tenantSupportRouter = Router({ mergeParams: true });

tenantSupportRouter.use(requireAuth, requireTenant);

tenantSupportRouter.get(
  '/tickets',
  requirePermission(ONBOARDING_PERMISSIONS.SUPPORT_READ),
  requireSupportTicketRead,
  supportController.listTickets,
);

tenantSupportRouter.post(
  '/tickets',
  requirePermission(ONBOARDING_PERMISSIONS.SUPPORT_CREATE),
  validate({ body: createTicketDto }),
  requireSupportTicketCreate,
  supportController.createTicket,
);

tenantSupportRouter.get(
  '/tickets/:ticketId',
  requirePermission(ONBOARDING_PERMISSIONS.SUPPORT_READ),
  requireSupportTicketGet,
  supportController.getTicket,
);

tenantSupportRouter.post(
  '/tickets/:ticketId/messages',
  requirePermission(ONBOARDING_PERMISSIONS.SUPPORT_REPLY),
  validate({ body: addTicketMessageDto }),
  requireSupportTicketReply,
  supportController.addMessage,
);

tenantSupportRouter.patch(
  '/tickets/:ticketId',
  requirePermission(ONBOARDING_PERMISSIONS.SUPPORT_CREATE),
  validate({ body: updateTicketDto }),
  requireSupportTicketUpdate,
  supportController.updateTicket,
);

// ─── Feedback Router ─────────────────────────────────────────────────────────

export const feedbackRouter = Router();

feedbackRouter.post('/', validate({ body: createFeedbackDto }), supportController.submitFeedback);

// ─── Platform Support Router ─────────────────────────────────────────────────

export const platformSupportRouter = Router();

platformSupportRouter.use(requirePlatformAuth);

platformSupportRouter.get(
  '/tickets',
  requirePlatformPermission(PLATFORM_PERMISSIONS.SUPPORT_TICKETS_READ),
  supportController.listPlatformTickets,
);

platformSupportRouter.get(
  '/feedback',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FEEDBACK_READ),
  supportController.listFeedback,
);
