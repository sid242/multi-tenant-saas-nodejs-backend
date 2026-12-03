import { Router } from 'express';

import { requireAuth } from '@/middleware/auth';
import { requirePermission } from '@/middleware/rbac';
import { requireTenant } from '@/middleware/tenant';
import { validate } from '@/middleware/validate';

import * as controller from './org.controller';
import * as dto from './org.dto';

const router: Router = Router();

router.use(requireAuth, requireTenant);

// Departments
router.get('/departments', requirePermission('departments:read'), controller.listDepartments);
router.post(
  '/departments',
  requirePermission('departments:create'),
  validate({ body: dto.createDepartmentDto }),
  controller.createDepartment,
);
router.patch(
  '/departments/:departmentId',
  requirePermission('departments:update'),
  validate({ params: dto.departmentIdParamDto, body: dto.updateDepartmentDto }),
  controller.updateDepartment,
);
router.delete(
  '/departments/:departmentId',
  requirePermission('departments:delete'),
  validate({ params: dto.departmentIdParamDto }),
  controller.deleteDepartment,
);

// Shifts
router.get('/shifts', requirePermission('shifts:read'), controller.listShifts);
router.post(
  '/shifts',
  requirePermission('shifts:create'),
  validate({ body: dto.createShiftDto }),
  controller.createShift,
);
router.patch(
  '/shifts/:shiftId',
  requirePermission('shifts:update'),
  validate({ params: dto.shiftIdParamDto, body: dto.updateShiftDto }),
  controller.updateShift,
);
router.delete(
  '/shifts/:shiftId',
  requirePermission('shifts:delete'),
  validate({ params: dto.shiftIdParamDto }),
  controller.deleteShift,
);

// Member Data Scopes & Tenant Geo Access
router.get(
  '/members/:memberId/scopes',
  requirePermission('member-scopes:read'),
  validate({ params: dto.memberIdParamDto }),
  controller.getMemberScopes,
);
router.put(
  '/members/:memberId/scopes',
  requirePermission('member-scopes:update'),
  validate({ params: dto.memberIdParamDto, body: dto.updateMemberScopesDto }),
  controller.updateMemberScopes,
);
router.get('/geo-access', requirePermission('member-scopes:read'), controller.getTenantGeoAccess);
router.put(
  '/geo-access',
  requirePermission('member-scopes:update'),
  validate({ body: dto.updateTenantGeoAccessDto }),
  controller.updateTenantGeoAccess,
);

// Reporting Hierarchy
router.get('/hierarchy', requirePermission('hierarchy:read'), controller.getHierarchyTree);
router.get(
  '/hierarchy/members/:memberId/chain',
  requirePermission('hierarchy:read'),
  validate({ params: dto.memberIdParamDto }),
  controller.getReportingChain,
);
router.patch(
  '/members/:memberId/manager',
  requirePermission('hierarchy:update'),
  validate({ params: dto.memberIdParamDto, body: dto.setManagerDto }),
  controller.setMemberManager,
);
router.post(
  '/hierarchy/rebuild',
  requirePermission('hierarchy:update'),
  controller.rebuildHierarchy,
);

// Entity Assignments
router.get(
  '/assignments/:entityType/:entityId',
  requirePermission('hierarchy:read'),
  validate({ params: dto.entityParamsDto }),
  controller.listEntityAssignees,
);
router.post(
  '/assignments',
  requirePermission('hierarchy:update'),
  validate({ body: dto.assignmentBodyDto }),
  controller.assignEntity,
);
router.delete(
  '/assignments',
  requirePermission('hierarchy:update'),
  validate({ body: dto.assignmentBodyDto }),
  controller.unassignEntity,
);

export default router;
