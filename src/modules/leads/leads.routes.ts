import { Router, type Request } from 'express';

import { tenantDb } from '@/db/tenancy/context';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requireAnyPermission, requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { requireResourcePolicy as requirePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';
import { requireModule } from '@/modules/optional-modules/availability';

import * as controller from './leads.controller';
import * as dto from './leads.dto';
import { leadCreateResource, normalizeLeadResource } from './leads.policy';
import { leadsRepo } from './leads.repository';

const router: Router = Router();
async function targetLead(req: Request) {
  const leadId = String(
    (req.valid?.params as Partial<dto.LeadIdParamDto> | undefined)?.leadId ?? req.params.leadId,
  );
  const record = await leadsRepo.findLeadById(req.tenant!.id, leadId, req.db);
  return record ? normalizeLeadResource(record) : null;
}

// All leads routes require user authentication and tenant resolution
router.use(requireAuth, requireTenant, requireModule('leads'));

router.get(
  '/',
  requirePermission('leads:read'),
  requirePolicy({ resource: 'leads', action: 'read' }),
  validate({ query: dto.listLeadsQueryDto }),
  controller.listLeads,
);

router.post(
  '/',
  requirePermission('leads:create'),
  validate({ body: dto.createLeadDto }),
  requirePolicy({
    resource: 'leads',
    action: 'create',
    getTargetResource: async (req) =>
      normalizeLeadResource(
        await leadCreateResource(
          req.tenant!.id,
          req.valid?.body as dto.CreateLeadDto,
          req.user?.id,
          req.db ?? tenantDb(),
        ),
      ),
  }),
  controller.createLead,
);

router.get(
  '/assignee-options',
  requireAnyPermission(['leads:read', 'leads:create', 'leads:update', 'leads:reassign']),
  controller.listAssigneeOptions,
);

router.get(
  '/org-options',
  requireAnyPermission(['leads:read', 'leads:create', 'leads:update']),
  controller.listOrgOptions,
);

router.get(
  '/summary',
  requirePermission('leads:read'),
  requirePolicy({ resource: 'leads', action: 'read' }),
  validate({ query: dto.leadFiltersDto }),
  controller.getLeadSummary,
);

router.post(
  '/bulk/status',
  requirePermission('leads:update'),
  requirePolicy({ resource: 'leads', action: 'update' }),
  validate({ body: dto.bulkLeadStatusDto }),
  controller.bulkUpdateStatus,
);

router.post(
  '/bulk/delete',
  requirePermission('leads:delete'),
  requirePolicy({ resource: 'leads', action: 'delete' }),
  validate({ body: dto.bulkLeadDeleteDto }),
  controller.bulkDelete,
);

router.get(
  '/:leadId',
  requirePermission('leads:read'),
  validate({ params: dto.leadIdParamDto }),
  requirePolicy({
    resource: 'leads',
    action: 'read',
    getTargetResource: targetLead,
  }),
  controller.getLead,
);

router.patch(
  '/:leadId',
  requirePermission('leads:update'),
  validate({ params: dto.leadIdParamDto, body: dto.updateLeadDto }),
  requirePolicy({
    resource: 'leads',
    action: 'update',
    getTargetResource: targetLead,
  }),
  controller.updateLead,
);

router.delete(
  '/:leadId',
  requirePermission('leads:delete'),
  validate({ params: dto.leadIdParamDto }),
  requirePolicy({
    resource: 'leads',
    action: 'delete',
    getTargetResource: targetLead,
  }),
  controller.deleteLead,
);

export default router;
