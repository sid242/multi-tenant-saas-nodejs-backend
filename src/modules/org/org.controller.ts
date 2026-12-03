import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';

import * as assignmentsService from './assignments.service';
import * as hierarchyService from './hierarchy.service';
import * as orgService from './org.service';

export const listDepartments = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.listDepartments(req.tenant!.id);
  AppResponse.ok(result, 'Departments retrieved successfully').send(res);
});

export const createDepartment = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.createDepartment(req.tenant!.id, req.valid!.body);
  AppResponse.created(result, 'Department created successfully').send(res);
});

export const updateDepartment = asyncHandler(async (req: Request, res: Response) => {
  const { departmentId } = req.valid!.params;
  const result = await orgService.updateDepartment(req.tenant!.id, departmentId, req.valid!.body);
  AppResponse.ok(result, 'Department updated successfully').send(res);
});

export const deleteDepartment = asyncHandler(async (req: Request, res: Response) => {
  const { departmentId } = req.valid!.params;
  const result = await orgService.deleteDepartment(req.tenant!.id, departmentId);
  AppResponse.ok(result, 'Department archived successfully').send(res);
});

export const listShifts = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.listShifts(req.tenant!.id);
  AppResponse.ok(result, 'Shifts retrieved successfully').send(res);
});

export const createShift = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.createShift(req.tenant!.id, req.valid!.body);
  AppResponse.created(result, 'Shift created successfully').send(res);
});

export const updateShift = asyncHandler(async (req: Request, res: Response) => {
  const { shiftId } = req.valid!.params;
  const result = await orgService.updateShift(req.tenant!.id, shiftId, req.valid!.body);
  AppResponse.ok(result, 'Shift updated successfully').send(res);
});

export const deleteShift = asyncHandler(async (req: Request, res: Response) => {
  const { shiftId } = req.valid!.params;
  const result = await orgService.deleteShift(req.tenant!.id, shiftId);
  AppResponse.ok(result, 'Shift deleted successfully').send(res);
});

export const getMemberScopes = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params;
  const result = await orgService.getMemberScopes(req.tenant!.id, memberId);
  AppResponse.ok(result, 'Member scopes retrieved successfully').send(res);
});

export const updateMemberScopes = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params;
  const grantedByMemberId = await orgService.findOperatorMemberId(req.tenant!.id, req.user!.id);
  const result = await orgService.replaceMemberScopes(
    req.tenant!.id,
    memberId,
    grantedByMemberId,
    req.valid!.body,
  );
  AppResponse.ok(result, 'Member scopes updated successfully').send(res);
});

export const getTenantGeoAccess = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.getTenantGeoAccess(req.tenant!.id);
  AppResponse.ok(result, 'Tenant geo access retrieved successfully').send(res);
});

export const updateTenantGeoAccess = asyncHandler(async (req: Request, res: Response) => {
  const result = await orgService.replaceTenantGeoAccess(req.tenant!.id, req.valid!.body.items);
  AppResponse.ok(result, 'Tenant geo access updated successfully').send(res);
});

export const getHierarchyTree = asyncHandler(async (req: Request, res: Response) => {
  const nodes = await hierarchyService.getHierarchyNodes(req.tenant!.id);
  AppResponse.ok(nodes, 'Hierarchy retrieved successfully').send(res);
});

export const getReportingChain = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params;
  const chain = await hierarchyService.getReportingChain(req.tenant!.id, memberId);
  AppResponse.ok(chain, 'Reporting chain retrieved successfully').send(res);
});

export const setMemberManager = asyncHandler(async (req: Request, res: Response) => {
  const { memberId } = req.valid!.params;
  await hierarchyService.setManager(req.tenant!.id, memberId, req.valid!.body.managerMemberId);
  AppResponse.ok(
    { memberId, managerMemberId: req.valid!.body.managerMemberId },
    'Manager updated successfully',
  ).send(res);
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

export const listEntityAssignees = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId } = req.valid!.params;
  const result = await assignmentsService.listEntityAssignees(req.tenant!.id, entityType, entityId);
  AppResponse.ok(result, 'Entity assignees retrieved successfully').send(res);
});

export const assignEntity = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId, assigneeMemberId } = req.valid!.body;
  const assignedByMemberId = await orgService.findOperatorMemberId(req.tenant!.id, req.user!.id);
  const result = await assignmentsService.assignEntity(
    req.tenant!.id,
    entityType,
    entityId,
    assigneeMemberId,
    assignedByMemberId,
  );
  AppResponse.created(result, 'Entity assigned successfully').send(res);
});

export const unassignEntity = asyncHandler(async (req: Request, res: Response) => {
  const { entityType, entityId, assigneeMemberId } = req.valid!.body;
  const removed = await assignmentsService.unassignEntity(
    req.tenant!.id,
    entityType,
    entityId,
    assigneeMemberId,
  );
  AppResponse.ok({ removed }, 'Entity unassigned successfully').send(res);
});
