import type { Request } from 'express';

import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

import * as auditRepo from './audit.repository';

export const requireAuditRead = requireResourcePolicy({
  resource: 'audit',
  action: 'read',
});

export const requireAuditExport = requireResourcePolicy({
  resource: 'audit',
  action: 'export',
});

export const requireAuditVerify = requireResourcePolicy({
  resource: 'audit',
  action: 'read',
  getTargetResource: (req: Request) => ({ tenantId: req.tenant!.id }),
});

export const requireAuditPolicyRead = requireResourcePolicy({
  resource: 'audit',
  action: 'read',
  getTargetResource: async (req: Request) => {
    const policy = await auditRepo.findTenantAuditPolicy(req.tenant!.id);
    return policy ? { ...policy, tenantId: req.tenant!.id } : { tenantId: req.tenant!.id };
  },
});

export const requireAuditPolicyManage = requireResourcePolicy({
  resource: 'audit',
  action: 'manage',
  getTargetResource: async (req: Request) => {
    const policy = await auditRepo.findTenantAuditPolicy(req.tenant!.id);
    return policy ? { ...policy, tenantId: req.tenant!.id } : { tenantId: req.tenant!.id };
  },
});

export const requireAccessInspect = requireResourcePolicy({
  resource: 'roles',
  action: 'read',
  getTargetResource: (req: Request) => ({ tenantId: req.tenant!.id }),
});
