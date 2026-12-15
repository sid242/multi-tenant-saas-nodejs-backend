import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import { enforceRelatedResourceAction } from '@/modules/access/pbac/context/pbac.resource-scope';
import {
  loadPolicyTarget,
  policyAssignmentType,
} from '@/modules/access/pbac/context/policy-target';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import * as auditService from '@/modules/audit/audit.service';
import { isModuleAvailable } from '@/modules/optional-modules/availability';
import { listAssignmentRecordOptions } from '@/modules/organization/assignments/assignment-options.service';
import * as assignmentsService from '@/modules/organization/assignments/assignments.service';
import * as hierarchyService from '@/modules/organization/hierarchy/hierarchy.service';

import { ASSIGNMENT_TARGETS, type AssignmentEntityType } from './assignments/assignment-targets';
import type {
  AssignmentBodyDto,
  CreateDepartmentDto,
  CreateShiftDto,
  ListOrgRecordsDto,
  SetManagerDto,
  UpdateDepartmentDto,
  UpdateMemberScopesDto,
  UpdateShiftDto,
  UpdateTenantGeoAccessDto,
} from './org.dto';
import * as orgService from './org.service';

async function requireAssignmentAccess(
  req: Request,
  entityType: AssignmentEntityType,
  entityId: string,
  action: 'read' | 'manage',
) {
  const target = ASSIGNMENT_TARGETS[entityType];
  if (target.resource === 'leads' && !(await isModuleAvailable('leads', req.tenant!.id)))
    throw AppError.notFound('Module unavailable');
  const record = await loadPolicyTarget(
    req.tenant!.id,
    target.resource,
    entityId,
    target.targetType,
  );
  await enforceRelatedResourceAction(
    target.resource,
    action === 'read' ? 'read' : target.manageAction,
    action === 'read' ? target.readPermission : target.managePermission,
    record,
  );
  return { storedType: policyAssignmentType(target.resource), target, record };
}

export const listDepartments = asyncHandler(async (req: Request, res: Response) => {
  const { items, meta } = await orgService.listDepartments(
    req.tenant!.id,
    req.valid?.query as ListOrgRecordsDto,
  );
  AppResponse.ok(items, 'Departments retrieved successfully', meta).send(res);
});

export const getOrgSummary = asyncHandler(async (req: Request, res: Response) => {
  AppResponse.ok(await orgService.getOrgSummary(req.tenant!.id, req.permissions ?? [])).send(res);
});

export const createDepartment = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.createDepartment(
    req.tenant!.id,
    req.valid!.body as CreateDepartmentDto,
  );
  AppResponse.created(result, 'Department created successfully').send(res);
});

export const updateDepartment = asyncHandler(async (req: Request, res: Response) => {
  const { departmentId } = req.valid!.params as { departmentId: string };
  const result = await orgService.updateDepartment(
    req.tenant!.id,
    departmentId,
    req.valid!.body as UpdateDepartmentDto,
  );
  AppResponse.ok(result, 'Department updated successfully').send(res);
});

export const deleteDepartment = asyncHandler(async (req: Request, res: Response) => {
  const { departmentId } = req.valid!.params as { departmentId: string };
  const result = await orgService.deleteDepartment(req.tenant!.id, departmentId);
  AppResponse.ok(result, 'Department archived successfully').send(res);
});

export const listShifts = asyncHandler(async (req: Request, res: Response) => {
  const { items, meta } = await orgService.listShifts(
    req.tenant!.id,
    req.valid?.query as ListOrgRecordsDto,
  );
  AppResponse.ok(items, 'Shifts retrieved successfully', meta).send(res);
});

export const createShift = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.createShift(req.tenant!.id, req.valid!.body as CreateShiftDto);
  AppResponse.created(result, 'Shift created successfully').send(res);
});

export const updateShift = asyncHandler(async (req: Request, res: Response) => {
  const { shiftId } = req.valid!.params as { shiftId: string };
  const result = await orgService.updateShift(
    req.tenant!.id,
    shiftId,
    req.valid!.body as UpdateShiftDto,
  );
  AppResponse.ok(result, 'Shift updated successfully').send(res);
});

export const deleteShift = asyncHandler(async (req: Request, res: Response) => {
  const { shiftId } = req.valid!.params as { shiftId: string };
  const result = await orgService.deleteShift(req.tenant!.id, shiftId);
  AppResponse.ok(result, 'Shift deleted successfully').send(res);
});

export const getMemberScopes = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params as { memberId: string };
  const result = await orgService.getMemberScopes(req.tenant!.id, memberId);
  AppResponse.ok(result, 'Member scopes retrieved successfully').send(res);
});

export const updateMemberScopes = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params as { memberId: string };
  const grantedByMemberId = await orgService.findOperatorMemberId(req.tenant!.id, req.user!.id);
  const result = await orgService.replaceMemberScopes(
    req.tenant!.id,
    memberId,
    grantedByMemberId,
    req.valid!.body as UpdateMemberScopesDto,
  );
  AppResponse.ok(result, 'Member scopes updated successfully').send(res);
});

export const getTenantGeoAccess = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.getTenantGeoAccess(req.tenant!.id);
  AppResponse.ok(result, 'Tenant geo access retrieved successfully').send(res);
});

export const updateTenantGeoAccess = asyncHandler(async (req: Request, res: Response) => {
  const { items } = req.valid!.body as UpdateTenantGeoAccessDto;
  const result = await orgService.replaceTenantGeoAccess(req.tenant!.id, items);
  AppResponse.ok(result, 'Tenant geo access updated successfully').send(res);
});

export const getHierarchyTree = asyncHandler(async (req: Request, res: Response) => {
  const nodes = await hierarchyService.getHierarchyNodes(req.tenant!.id);
  AppResponse.ok(nodes, 'Hierarchy retrieved successfully').send(res);
});

export const getReportingChain = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params as { memberId: string };
  const chain = await hierarchyService.getReportingChain(req.tenant!.id, memberId);
  AppResponse.ok(chain, 'Reporting chain retrieved successfully').send(res);
});

export const setMemberManager = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params as { memberId: string };
  const { managerMemberId } = req.valid!.body as SetManagerDto;
  await hierarchyService.setManager(req.tenant!.id, memberId, managerMemberId);
  AppResponse.ok({ memberId, managerMemberId }, 'Manager updated successfully').send(res);
});

export const rebuildHierarchy = asyncHandler(async (req: Request, res: Response) => {
  if (req.query.sync === 'true') {
    const count = await hierarchyService.rebuildTenantHierarchy(req.tenant!.id);
    AppResponse.ok({ rebuiltRows: count }, 'Hierarchy rebuilt successfully').send(res);
    return;
  }
  const queued = await hierarchyService.enqueueHierarchyRebuild(req.tenant!.id);
  new AppResponse(202, queued, 'Hierarchy rebuild enqueued').send(res);
});

export const listAssignmentRecords = asyncHandler(async (req: Request, res: Response) => {
  const { entityType } = req.valid!.params as { entityType: AssignmentEntityType };
  const target = ASSIGNMENT_TARGETS[entityType];
  if (target.resource === 'leads' && !(await isModuleAvailable('leads', req.tenant!.id))) {
    throw AppError.notFound('Module unavailable');
  }
  const permissions = req.permissions ?? [];
  if (!permissions.includes('*') && !permissions.includes(target.readPermission)) {
    throw AppError.forbidden(`Missing required permission: ${target.readPermission}`);
  }
  const query = req.valid?.query as ListOrgRecordsDto | undefined;
  const result = await listAssignmentRecordOptions(
    req.tenant!.id,
    entityType,
    query?.search,
    query?.limit,
  );
  AppResponse.ok(result, 'Assignment record options retrieved successfully').send(res);
});

export const listEntityAssignees = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId } = req.valid!.params as {
    entityType: AssignmentEntityType;
    entityId: string;
  };
  const { storedType } = await requireAssignmentAccess(req, entityType, entityId, 'read');
  const result = await assignmentsService.listEntityAssignees(req.tenant!.id, storedType, entityId);
  AppResponse.ok(result, 'Entity assignees retrieved successfully').send(res);
});

export const assignEntity = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId, assigneeMemberId } = req.valid!.body as AssignmentBodyDto;
  const { storedType } = await requireAssignmentAccess(req, entityType, entityId, 'manage');
  const assignedByMemberId = await orgService.findOperatorMemberId(req.tenant!.id, req.user!.id);
  const result = await assignmentsService.assignEntity(
    req.tenant!.id,
    storedType,
    entityId,
    assigneeMemberId,
    assignedByMemberId,
  );
  await auditService.logSecurityEvent({
    tenantId: req.tenant!.id,
    actorUserId: req.user?.id,
    action: 'entity.assigned',
    entityType: storedType,
    entityId,
    metadata: { assigneeMemberId },
  });
  AppResponse.created(result, 'Entity assigned successfully').send(res);
});

export const unassignEntity = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId, assigneeMemberId } = req.valid!.body as AssignmentBodyDto;
  const { storedType } = await requireAssignmentAccess(req, entityType, entityId, 'manage');
  const removed = await assignmentsService.unassignEntity(
    req.tenant!.id,
    storedType,
    entityId,
    assigneeMemberId,
  );
  await auditService.logSecurityEvent({
    tenantId: req.tenant!.id,
    actorUserId: req.user?.id,
    action: 'entity.unassigned',
    entityType: storedType,
    entityId,
    metadata: { assigneeMemberId, removed },
  });
  AppResponse.ok({ removed }, 'Entity unassigned successfully').send(res);
});

export const getAssignmentAccess = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId } = req.valid!.params as {
    entityType: AssignmentEntityType;
    entityId: string;
  };
  const { target, record } = await requireAssignmentAccess(req, entityType, entityId, 'read');
  const permissions = req.permissions ?? [];
  const hasPermission = (permission: string) =>
    permissions.includes('*') || permissions.includes(permission);
  let canManage = false;
  if (hasPermission('hierarchy:update') && hasPermission(target.managePermission)) {
    canManage =
      req.membership?.roles?.includes('OWNER') === true ||
      (req.isSupportSession === true && req.supportSession?.scope === 'FULL_ADMIN');
    if (!canManage && req.actorContext && !req.isSupportSession) {
      const orgAllows = (
        await pbacService.evaluateAccess(
          req.tenant!.id,
          req.membership?.roleIds ?? [],
          'org',
          'update',
          {
            actor: req.actorContext,
            resource: { tenantId: req.tenant!.id, targetType: 'Workspace' },
            env: { currentTime: new Date() },
          },
        )
      ).allowed;
      canManage =
        orgAllows &&
        (
          await pbacService.evaluateAccess(
            req.tenant!.id,
            req.membership?.roleIds ?? [],
            target.resource,
            target.manageAction,
            { actor: req.actorContext, resource: record, env: { currentTime: new Date() } },
          )
        ).allowed;
    }
  }
  AppResponse.ok({ canManage }).send(res);
});
