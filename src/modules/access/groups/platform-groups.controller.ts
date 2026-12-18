import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';

import type {
  AddPlatformGroupMembersInput,
  BindPolicyInput,
  BindRoleInput,
  CreateGroupInput,
  GroupIdParam,
  GroupPolicyParams,
  GroupRoleParams,
  ListGroupsQuery,
  PlatformGroupMemberParams,
  UpdateGroupInput,
} from './groups.dto';
import * as groupsService from './groups.service';

export const createPlatformGroup = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupsService.createPlatformGroup(
    req.staff!.id,
    req.valid!.body as CreateGroupInput,
  );
  AppResponse.created(result, 'Platform group created successfully').send(res);
});

export const listPlatformGroups = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupsService.listPlatformGroups(req.valid!.query as ListGroupsQuery);
  AppResponse.ok(result, 'Platform groups retrieved successfully').send(res);
});

export const getPlatformGroup = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.getPlatformGroup(groupId);
  AppResponse.ok(result, 'Platform group retrieved successfully').send(res);
});

export const updatePlatformGroup = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.updatePlatformGroup(
    groupId,
    req.staff!.id,
    req.valid!.body as UpdateGroupInput,
  );
  AppResponse.ok(result, 'Platform group updated successfully').send(res);
});

export const archivePlatformGroup = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.archivePlatformGroup(groupId, req.staff!.id);
  AppResponse.ok(result, 'Platform group archived successfully').send(res);
});

export const deletePlatformGroupPermanent = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.deletePlatformGroupPermanent(groupId, req.staff!.id);
  AppResponse.ok(result, 'Platform group permanently deleted').send(res);
});

export const listPlatformGroupMembers = asyncHandler(async (req: Request, res: Response) => {
  const { groupId } = req.valid!.params as GroupIdParam;
  const { page, limit } = req.valid!.query as ListGroupsQuery;

  const result = await groupsService.listPlatformGroupMembers(groupId, page, limit);
  AppResponse.ok(result, 'Platform group members retrieved successfully').send(res);
});

export const addPlatformGroupMembers = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.addPlatformGroupMembers(
    groupId,
    req.staff!.id,
    req.valid!.body as AddPlatformGroupMembersInput,
  );
  AppResponse.ok(result, 'Staff members added to platform group successfully').send(res);
});

export const removePlatformGroupMember = asyncHandler(async (req: Request, res: Response) => {
  const params = req.valid?.params as Partial<PlatformGroupMemberParams> | undefined;
  const groupId = String(params?.groupId ?? req.params.groupId);
  const staffId = String(params?.staffId ?? req.params.staffId);
  await groupsService.removePlatformGroupMember(groupId, req.staff!.id, staffId);
  AppResponse.ok({ success: true }, 'Staff member removed from platform group successfully').send(
    res,
  );
});

export const listPlatformGroupRoles = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.listPlatformGroupRoles(groupId);
  AppResponse.ok(result, 'Platform group roles retrieved successfully').send(res);
});

export const bindPlatformGroupRole = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.bindPlatformGroupRole(
    groupId,
    req.staff!.id,
    req.valid!.body as BindRoleInput,
  );
  AppResponse.ok(result, 'Role bound to platform group successfully').send(res);
});

export const unbindPlatformGroupRole = asyncHandler(async (req: Request, res: Response) => {
  const params = req.valid?.params as Partial<GroupRoleParams> | undefined;
  const groupId = String(params?.groupId ?? req.params.groupId);
  const roleId = String(params?.roleId ?? req.params.roleId);
  await groupsService.unbindPlatformGroupRole(groupId, req.staff!.id, roleId);
  AppResponse.ok({ success: true }, 'Role unbound from platform group successfully').send(res);
});

export const getPlatformGroupPermissions = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.getPlatformGroupPermissions(groupId);
  AppResponse.ok(result, 'Platform group permissions retrieved successfully').send(res);
});

export const listPlatformGroupPolicies = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.listPlatformGroupPolicies(groupId);
  AppResponse.ok(result, 'Platform group policies retrieved successfully').send(res);
});

export const bindPlatformGroupPolicy = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.bindPlatformGroupPolicy(
    groupId,
    req.staff!.id,
    req.valid!.body as BindPolicyInput,
  );
  AppResponse.ok(result, 'Policy bound to platform group successfully').send(res);
});

export const unbindPlatformGroupPolicy = asyncHandler(async (req: Request, res: Response) => {
  const params = req.valid?.params as Partial<GroupPolicyParams> | undefined;
  const groupId = String(params?.groupId ?? req.params.groupId);
  const policyId = String(params?.policyId ?? req.params.policyId);
  await groupsService.unbindPlatformGroupPolicy(groupId, req.staff!.id, policyId);
  AppResponse.ok({ success: true }, 'Policy unbound from platform group successfully').send(res);
});
