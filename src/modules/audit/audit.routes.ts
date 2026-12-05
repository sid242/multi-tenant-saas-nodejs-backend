import { Router } from 'express';

import { validate } from '@/middleware/validate';
import { requirePermission } from '@/modules/access/guards/rbac';

import * as controller from './audit.controller';
import * as dto from './audit.dto';
import {
  requireAccessInspect,
  requireAuditExport,
  requireAuditPolicyManage,
  requireAuditPolicyRead,
  requireAuditRead,
  requireAuditVerify,
} from './audit.policy';

export const tenantAuditRouter: Router = Router({ mergeParams: true });

// Audit Logs & Search
tenantAuditRouter.get(
  '/',
  requirePermission('audit:read'),
  requireAuditRead,
  validate({ query: dto.searchAuditLogsQueryDto }),
  controller.getTenantAuditLogs,
);

// Tamper-Evidence Cryptographic Chain Verification
tenantAuditRouter.get(
  '/verify',
  requirePermission('audit:read'),
  requireAuditVerify,
  controller.verifyTenantAuditChain,
);

// Compliance Export (Streamed CSV / JSON)
tenantAuditRouter.get(
  '/export',
  requirePermission('audit:export'),
  requireAuditExport,
  validate({ query: dto.exportAuditLogsQueryDto }),
  controller.exportTenantAuditLogs,
);

// Retention Policies
tenantAuditRouter.get(
  '/policy',
  requirePermission('audit:read'),
  requireAuditPolicyRead,
  controller.getTenantAuditPolicy,
);

tenantAuditRouter.put(
  '/policy',
  requirePermission('audit:retention:manage'),
  requireAuditPolicyManage,
  validate({ body: dto.updateTenantAuditPolicyDto }),
  controller.updateTenantAuditPolicy,
);

export const tenantAccessRouter: Router = Router({ mergeParams: true });

// Effective Access Introspection
tenantAccessRouter.get(
  '/effective/:userId',
  requirePermission('access:read'),
  requireAccessInspect,
  controller.getEffectiveAccess,
);

// Zero-Mutation Access Simulator
tenantAccessRouter.post(
  '/simulate',
  requirePermission('access:simulate'),
  requireAccessInspect,
  validate({ body: dto.simulateAccessDto }),
  controller.simulateAccess,
);
