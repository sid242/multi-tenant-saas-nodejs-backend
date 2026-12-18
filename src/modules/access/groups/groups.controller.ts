import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';

import type {
  AddTenantGroupMembersInput,
  BindPolicyInput,
  BindRoleInput,
  CreateGroupInput,
  GroupIdParam,
  GroupMemberParams,
  GroupPolicyParams,
  GroupRoleParams,
  ListGroupsQuery,
  UpdateGroupInput,
} from './groups.dto';
import * as groupsService from './groups.service';

export const createGroup = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupsService.createTenantGroup(
    req.tenant!.id,
    req.user!.id,
    req.valid!.body as CreateGroupInput,
  );
  AppResponse.created(result, 'User group created successfully').send(res);
});

export const listGroups = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupsService.listTenantGroups(
    req.tenant!.id,
    req.valid!.query as ListGroupsQuery,
  );
  AppResponse.ok(result, 'User groups retrieved successfully').send(res);
});

export const getGroup = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.getTenantGroup(req.tenant!.id, groupId);
  AppResponse.ok(result, 'User group retrieved successfully').send(res);
});

export const updateGroup = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.updateTenantGroup(
    req.tenant!.id,
    groupId,
    req.user!.id,
    req.valid!.body as UpdateGroupInput,
  );
  AppResponse.ok(result, 'User group updated successfully').send(res);
});

export const archiveGroup = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.archiveTenantGroup(req.tenant!.id, groupId, req.user!.id);
  AppResponse.ok(result, 'User group archived successfully').send(res);
});

export const deleteGroupPermanent = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.deleteTenantGroupPermanent(
    req.tenant!.id,
    groupId,
    req.user!.id,
  );
  AppResponse.ok(result, 'User group permanently deleted').send(res);
});

export const listGroupMembers = asyncHandler(async (req: Request, res: Response) => {
  const { groupId } = req.valid!.params as GroupIdParam;
  const { page, limit } = req.valid!.query as ListGroupsQuery;

  const result = await groupsService.listTenantGroupMembers(req.tenant!.id, groupId, page, limit);
  AppResponse.ok(result, 'Group members retrieved successfully').send(res);
});

export const addGroupMembers = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.addTenantGroupMembers(
    req.tenant!.id,
    groupId,
    req.user!.id,
    req.valid!.body as AddTenantGroupMembersInput,
  );
  AppResponse.ok(result, 'Members added to user group successfully').send(res);
});

export const removeGroupMember = asyncHandler(async (req: Request, res: Response) => {
  const params = req.valid?.params as Partial<GroupMemberParams> | undefined;
  const groupId = String(params?.groupId ?? req.params.groupId);
  const userId = String(params?.userId ?? req.params.userId);
  await groupsService.removeTenantGroupMember(req.tenant!.id, groupId, req.user!.id, userId);
  AppResponse.ok({ success: true }, 'Member removed from user group successfully').send(res);
});

export const listGroupRoles = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.listTenantGroupRoles(req.tenant!.id, groupId);
  AppResponse.ok(result, 'Group roles retrieved successfully').send(res);
});

export const bindGroupRole = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.bindTenantGroupRole(
    req.tenant!.id,
    groupId,
    req.user!.id,
    req.valid!.body as BindRoleInput,
  );
  AppResponse.ok(result, 'Role bound to user group successfully').send(res);
});

export const unbindGroupRole = asyncHandler(async (req: Request, res: Response) => {
  const params = req.valid?.params as Partial<GroupRoleParams> | undefined;
  const groupId = String(params?.groupId ?? req.params.groupId);
  const roleId = String(params?.roleId ?? req.params.roleId);
  await groupsService.unbindTenantGroupRole(req.tenant!.id, groupId, req.user!.id, roleId);
  AppResponse.ok({ success: true }, 'Role unbound from user group successfully').send(res);
});

export const getGroupPermissions = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.getTenantGroupPermissions(req.tenant!.id, groupId);
  AppResponse.ok(result, 'Group contributed permissions retrieved successfully').send(res);
});

export const listGroupPolicies = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.listTenantGroupPolicies(req.tenant!.id, groupId);
  AppResponse.ok(result, 'Group policies retrieved successfully').send(res);
});

export const bindGroupPolicy = asyncHandler(async (req: Request, res: Response) => {
  const groupId = String(
    (req.valid?.params as GroupIdParam | undefined)?.groupId ?? req.params.groupId,
  );
  const result = await groupsService.bindTenantGroupPolicy(
    req.tenant!.id,
    groupId,
    req.user!.id,
    req.valid!.body as BindPolicyInput,
  );
  AppResponse.ok(result, 'Policy bound to user group successfully').send(res);
});

export const unbindGroupPolicy = asyncHandler(async (req: Request, res: Response) => {
  const params = req.valid?.params as Partial<GroupPolicyParams> | undefined;
  const groupId = String(params?.groupId ?? req.params.groupId);
  const policyId = String(params?.policyId ?? req.params.policyId);
  await groupsService.unbindTenantGroupPolicy(req.tenant!.id, groupId, req.user!.id, policyId);
  AppResponse.ok({ success: true }, 'Policy unbound from user group successfully').send(res);
});
