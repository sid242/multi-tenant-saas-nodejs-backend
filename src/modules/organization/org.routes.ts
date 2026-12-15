import { Router } from 'express';

import { tenantLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requireAnyPermission, requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { requirePolicyReadContext } from '@/modules/access/pbac/context/pbac.resource-scope';

import * as controller from './org.controller';
import * as dto from './org.dto';
import {
  requireOrgDeptCreate,
  requireOrgDeptDelete,
  requireOrgDeptList,
  requireOrgDeptUpdate,
  requireOrgReadTarget,
  requireOrgShiftCreate,
  requireOrgShiftDelete,
  requireOrgShiftList,
  requireOrgShiftUpdate,
  requireOrgUpdateTarget,
} from './org.guard';

const router: Router = Router();

router.use(requireAuth, requireTenant);

router.get(
  '/summary',
  requireAnyPermission(['departments:read', 'shifts:read', 'members:read', 'roles:read']),
  requirePolicyReadContext,
  controller.getOrgSummary,
);

// Departments
router.get(
  '/departments',
  requirePermission('departments:read'),
  requireOrgDeptList,
  validate({ query: dto.listOrgRecordsDto }),
  controller.listDepartments,
);
router.post(
  '/departments',
  requirePermission('departments:create'),
  validate({ body: dto.createDepartmentDto }),
  requireOrgDeptCreate,
  controller.createDepartment,
);
router.patch(
  '/departments/:departmentId',
  requirePermission('departments:update'),
  validate({ params: dto.departmentIdParamDto, body: dto.updateDepartmentDto }),
  requireOrgDeptUpdate,
  controller.updateDepartment,
);
router.delete(
  '/departments/:departmentId',
  requirePermission('departments:delete'),
  validate({ params: dto.departmentIdParamDto }),
  requireOrgDeptDelete,
  controller.deleteDepartment,
);

// Shifts
router.get(
  '/shifts',
  requirePermission('shifts:read'),
  requireOrgShiftList,
  validate({ query: dto.listOrgRecordsDto }),
  controller.listShifts,
);
router.post(
  '/shifts',
  requirePermission('shifts:create'),
  validate({ body: dto.createShiftDto }),
  requireOrgShiftCreate,
  controller.createShift,
);
router.patch(
  '/shifts/:shiftId',
  requirePermission('shifts:update'),
  validate({ params: dto.shiftIdParamDto, body: dto.updateShiftDto }),
  requireOrgShiftUpdate,
  controller.updateShift,
);
router.delete(
  '/shifts/:shiftId',
  requirePermission('shifts:delete'),
  validate({ params: dto.shiftIdParamDto }),
  requireOrgShiftDelete,
  controller.deleteShift,
);

// Member Data Scopes & Tenant Geo Access
router.get(
  '/members/:memberId/scopes',
  requirePermission('member-scopes:read'),
  validate({ params: dto.memberIdParamDto }),
  requireOrgReadTarget,
  controller.getMemberScopes,
);
router.put(
  '/members/:memberId/scopes',
  requirePermission('member-scopes:update'),
  validate({ params: dto.memberIdParamDto, body: dto.updateMemberScopesDto }),
  requireOrgUpdateTarget,
  controller.updateMemberScopes,
);
router.get(
  '/geo-access',
  requirePermission('member-scopes:read'),
  requireOrgReadTarget,
  controller.getTenantGeoAccess,
);
router.put(
  '/geo-access',
  requirePermission('member-scopes:update'),
  validate({ body: dto.updateTenantGeoAccessDto }),
  requireOrgUpdateTarget,
  controller.updateTenantGeoAccess,
);

// Reporting Hierarchy
router.get(
  '/hierarchy',
  requirePermission('hierarchy:read'),
  requireOrgReadTarget,
  controller.getHierarchyTree,
);
router.get(
  '/hierarchy/members/:memberId/chain',
  requirePermission('hierarchy:read'),
  validate({ params: dto.memberIdParamDto }),
  requireOrgReadTarget,
  controller.getReportingChain,
);
router.patch(
  '/members/:memberId/manager',
  requirePermission('hierarchy:update'),
  validate({ params: dto.memberIdParamDto, body: dto.setManagerDto }),
  requireOrgUpdateTarget,
  controller.setMemberManager,
);
router.post(
  '/hierarchy/rebuild',
  requirePermission('hierarchy:update'),
  requireOrgUpdateTarget,
  controller.rebuildHierarchy,
);

// Entity Assignments
router.get(
  '/assignments/:entityType/records',
  requirePermission('hierarchy:read'),
  validate({ params: dto.entityTypeParamsDto, query: dto.listOrgRecordsDto }),
  requireOrgReadTarget,
  controller.listAssignmentRecords,
);
router.get(
  '/assignments/:entityType/:entityId/access',
  tenantLimiter,
  requirePermission('hierarchy:read'),
  validate({ params: dto.entityParamsDto }),
  requireOrgReadTarget,
  controller.getAssignmentAccess,
);
router.get(
  '/assignments/:entityType/:entityId',
  requirePermission('hierarchy:read'),
  validate({ params: dto.entityParamsDto }),
  requireOrgReadTarget,
  controller.listEntityAssignees,
);
router.post(
  '/assignments',
  requirePermission('hierarchy:update'),
  validate({ body: dto.assignmentBodyDto }),
  requireOrgUpdateTarget,
  controller.assignEntity,
);
router.delete(
  '/assignments',
  requirePermission('hierarchy:update'),
  validate({ body: dto.assignmentBodyDto }),
  requireOrgUpdateTarget,
  controller.unassignEntity,
);

export default router;
