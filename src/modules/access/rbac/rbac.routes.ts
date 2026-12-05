import { Router } from 'express';

import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requireAnyPermission, requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';

import * as controller from './rbac.controller';
import * as dto from './rbac.dto';
import {
  requireRoleCatalogRead,
  requireRoleClone,
  requireRoleCreate,
  requireRoleDelete,
  requireRoleGet,
  requireRoleRead,
  requireRoleUpdate,
  requireTenantModuleToggle,
} from './rbac.guard';

const router: Router = Router();

// ==========================================
// Modules & Permissions Catalog (Read-Only for Tenant Role Management)
// ==========================================
router.get(
  '/modules',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleCatalogRead,
  controller.listModules,
);

router.get(
  '/modules/:moduleId',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleCatalogRead,
  controller.getModule,
);

router.get(
  '/permissions',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleCatalogRead,
  controller.listPermissions,
);

router.get(
  '/permissions/:permissionId',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleCatalogRead,
  controller.getPermission,
);

// ==========================================
// Tenant-Scoped Dynamic Roles
// ==========================================
router.get(
  '/tenants/:tenantId/roles',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleRead,
  validate({ query: dto.listRolesFilterDto }),
  controller.listTenantRoles,
);

router.get(
  '/tenants/:tenantId/roles/:roleId',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleGet,
  controller.getTenantRole,
);

router.post(
  '/tenants/:tenantId/roles',
  requireAuth,
  requireTenant,
  requirePermission('roles:create'),
  requireRoleCreate,
  validate({ body: dto.createRoleDto }),
  controller.createTenantRole,
);

router.patch(
  '/tenants/:tenantId/roles/:roleId',
  requireAuth,
  requireTenant,
  requirePermission('roles:update'),
  requireRoleUpdate,
  validate({ body: dto.updateRoleDto }),
  controller.updateTenantRole,
);

router.delete(
  '/tenants/:tenantId/roles/:roleId',
  requireAuth,
  requireTenant,
  requirePermission('roles:delete'),
  requireRoleDelete,
  controller.deleteTenantRole,
);

router.post(
  '/tenants/:tenantId/roles/:roleId/clone',
  requireAuth,
  requireTenant,
  requirePermission('roles:create'),
  requireRoleClone,
  validate({ body: dto.cloneRoleDto }),
  controller.cloneTenantRole,
);

router.get(
  '/tenants/:tenantId/access/explain',
  requireAuth,
  requireTenant,
  requirePermission('roles:read'),
  requireRoleCatalogRead,
  validate({ query: dto.explainAccessQueryDto }),
  controller.explainMemberAccess,
);

// ==========================================
// Tenant-Scoped Module Entitlements / Feature Gating
// ==========================================
router.get(
  '/tenants/:tenantId/modules',
  requireAuth,
  requireTenant,
  requireAnyPermission(['modules:read', 'roles:read']),
  controller.listTenantModules,
);

router.patch(
  '/tenants/:tenantId/modules/:moduleId',
  requireAuth,
  requireTenant,
  requireAnyPermission(['modules:manage', 'tenants:update']),
  requireTenantModuleToggle,
  validate({ body: dto.toggleModuleDto }),
  controller.toggleTenantModule,
);

export default router;
