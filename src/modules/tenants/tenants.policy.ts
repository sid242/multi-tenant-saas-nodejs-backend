import type { Request, RequestHandler } from 'express';

import { AppError } from '@/lib/errors';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

import * as tenantsRepo from './tenants.repository';

async function tenantTarget(req: Request) {
  const tenant = await tenantsRepo.findTenantById(req.tenant!.id);
  return tenant ? { ...tenant, tenantId: tenant.id } : null;
}

export const requireTenantRead = requireResourcePolicy({
  resource: 'tenants',
  action: 'read',
  getTargetResource: tenantTarget,
});

export const requireTenantUpdate = requireResourcePolicy({
  resource: 'tenants',
  action: 'update',
  getTargetResource: tenantTarget,
});

export const requireTenantExport = requireResourcePolicy({
  resource: 'tenants',
  action: 'export',
  getTargetResource: tenantTarget,
});

const tenantClosePolicy = requireResourcePolicy({
  resource: 'tenants',
  action: 'close',
  getTargetResource: tenantTarget,
});

export const requireTenantClose: RequestHandler = (req, res, next) => {
  if (req.isSupportSession || !req.membership?.roles?.includes('OWNER')) {
    return next(AppError.forbidden('Only a workspace Owner can close or restore the workspace'));
  }
  return tenantClosePolicy(req, res, next);
};

export const requireTenantAuditLogList = requireResourcePolicy({
  resource: 'audit',
  action: 'read',
});

export const requireTenantSupportAccessRead = requireResourcePolicy({
  resource: 'audit',
  action: 'read',
  getTargetResource: tenantTarget,
});

export const requireTenantBillingRead = requireResourcePolicy({
  resource: 'billing',
  action: 'read',
  getTargetResource: tenantTarget,
});
