import type { Request } from 'express';
import { z } from 'zod';

import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

import * as rbacRepo from './rbac.repository';

async function roleTarget(req: Request) {
  const roleId = z.string().uuid().parse(req.params?.roleId);
  const role = await rbacRepo.findRoleById(roleId);
  if (!role || (role.tenantId && role.tenantId !== req.tenant!.id)) {
    return null;
  }
  return {
    ...role,
    tenantId: req.tenant!.id,
  };
}

export const requireRoleRead = requireResourcePolicy({
  resource: 'roles',
  action: 'read',
});

export const requireRoleCatalogRead = requireResourcePolicy({
  resource: 'roles',
  action: 'read',
  getTargetResource: (req: Request) => ({ tenantId: req.tenant!.id }),
});

export const requireRoleGet = requireResourcePolicy({
  resource: 'roles',
  action: 'read',
  getTargetResource: roleTarget,
});

export const requireRoleCreate = requireResourcePolicy({
  resource: 'roles',
  action: 'create',
  getTargetResource: (req: Request) => ({
    ...(req.valid?.body ?? req.body),
    tenantId: req.tenant!.id,
  }),
});

export const requireRoleClone = requireResourcePolicy({
  resource: 'roles',
  action: 'create',
  getTargetResource: roleTarget,
});

export const requireRoleUpdate = requireResourcePolicy({
  resource: 'roles',
  action: 'update',
  getTargetResource: roleTarget,
});

export const requireRoleDelete = requireResourcePolicy({
  resource: 'roles',
  action: 'delete',
  getTargetResource: roleTarget,
});

export const requireTenantModuleToggle = requireResourcePolicy({
  resource: 'tenants',
  action: 'update',
  getTargetResource: (req: Request) => ({
    tenantId: req.tenant!.id,
    moduleId: req.params?.moduleId,
  }),
});
