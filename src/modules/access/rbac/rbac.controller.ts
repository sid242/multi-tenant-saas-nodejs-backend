import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import type {
  CloneRoleDto,
  CreateModuleDto,
  CreatePermissionDto,
  CreateRoleDto,
  ExplainAccessQueryDto,
  ListRolesFilterDto,
  ToggleModuleDto,
  UpdateModuleDto,
  UpdatePermissionDto,
  UpdateRoleDto,
} from './rbac.dto';
import * as rbacRepo from './rbac.repository';
import * as rbacService from './rbac.service';

export const listPermissions = asyncHandler(async (_req: Request, res: Response) => {
  const perms = await rbacRepo.findAllPermissions();
  AppResponse.ok(perms).send(res);
});

export const getPermission = asyncHandler(async (req: Request, res: Response) => {
  const permissionId = String(req.params.permissionId);
  const result = await rbacService.getPermissionById(permissionId);
  AppResponse.ok(result).send(res);
});

export const createPermission = asyncHandler(async (req: Request, res: Response) => {
  const body = req.valid!.body as CreatePermissionDto;
  const moduleId = req.params.moduleId ? String(req.params.moduleId) : body.moduleId;
  if (!moduleId) {
    throw AppError.badRequest('Module ID is required');
  }
  const result = await rbacService.createPermission({
    ...body,
    moduleId,
  });
  AppResponse.created(result, 'Permission created successfully').send(res);
});

export const updatePermission = asyncHandler(async (req: Request, res: Response) => {
  const permissionId = String(req.params.permissionId);
  const result = await rbacService.updatePermission(
    permissionId,
    req.valid!.body as UpdatePermissionDto,
  );
  AppResponse.ok(result, 'Permission updated successfully').send(res);
});

export const deletePermission = asyncHandler(async (req: Request, res: Response) => {
  const permissionId = String(req.params.permissionId);
  await rbacService.deletePermission(permissionId);
  AppResponse.ok({ message: 'Permission deleted successfully' }).send(res);
});

export const listModules = asyncHandler(async (_req: Request, res: Response) => {
  const tree = await rbacService.listModulesWithPermissions();
  AppResponse.ok(tree).send(res);
});

export const getModule = asyncHandler(async (req: Request, res: Response) => {
  const moduleId = String(req.params.moduleId);
  const result = await rbacService.getModuleById(moduleId);
  AppResponse.ok(result).send(res);
});

export const createModule = asyncHandler(async (req: Request, res: Response) => {
  const result = await rbacService.createModule(req.valid!.body as CreateModuleDto);
  AppResponse.created(result, 'Module created successfully').send(res);
});

export const updateModule = asyncHandler(async (req: Request, res: Response) => {
  const moduleId = String(req.params.moduleId);
  const result = await rbacService.updateModule(moduleId, req.valid!.body as UpdateModuleDto);
  AppResponse.ok(result, 'Module updated successfully').send(res);
});

export const deleteModule = asyncHandler(async (req: Request, res: Response) => {
  const moduleId = String(req.params.moduleId);
  await rbacService.deleteModule(moduleId);
  AppResponse.ok({ message: 'Module deleted successfully' }).send(res);
});

export const listTenantRoles = asyncHandler(async (req: Request, res: Response) => {
  const filters = (req.valid?.query ?? {}) as ListRolesFilterDto;
  const result = await rbacService.listRoles(req.tenant?.id ?? null, filters);
  AppResponse.ok(result.items, undefined, {
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
  }).send(res);
});

export const getTenantRole = asyncHandler(async (req: Request, res: Response) => {
  const roleId = String(req.params.roleId);
  const result = await rbacService.getRoleById(req.tenant!.id, roleId);
  AppResponse.ok(result).send(res);
});

export const createTenantRole = asyncHandler(async (req: Request, res: Response) => {
  const result = await rbacService.createCustomTenantRole(
    req.tenant!.id,
    req.valid!.body as CreateRoleDto,
    req.user?.id,
  );
  AppResponse.created(result, 'Role created successfully').send(res);
});

export const updateTenantRole = asyncHandler(async (req: Request, res: Response) => {
  const roleId = String(req.params.roleId);
  const result = await rbacService.updateCustomTenantRole(
    req.tenant!.id,
    roleId,
    req.valid!.body as UpdateRoleDto,
    req.user?.id,
  );
  AppResponse.ok(result, 'Role updated successfully').send(res);
});

export const deleteTenantRole = asyncHandler(async (req: Request, res: Response) => {
  const roleId = String(req.params.roleId);
  await rbacService.deleteTenantRole(req.tenant!.id, roleId);
  AppResponse.ok({ message: 'Role deleted successfully' }).send(res);
});

export const cloneTenantRole = asyncHandler(async (req: Request, res: Response) => {
  const roleId = String(req.params.roleId);
  const result = await rbacService.cloneTenantRole(
    req.tenant!.id,
    roleId,
    req.valid!.body as CloneRoleDto,
    req.user?.id,
  );
  AppResponse.created(result, 'Role cloned successfully').send(res);
});

export const explainMemberAccess = asyncHandler(async (req: Request, res: Response) => {
  const { memberId, permission, ...target } = req.valid!.query as ExplainAccessQueryDto;
  const result = await rbacService.explainMemberAccess(
    req.tenant!.id,
    memberId,
    permission,
    target,
  );
  AppResponse.ok(result).send(res);
});

export const listTenantModules = asyncHandler(async (req: Request, res: Response) => {
  const modules = await rbacService.listTenantModules(req.tenant!.id);
  AppResponse.ok(modules).send(res);
});

export const toggleTenantModule = asyncHandler(async (req: Request, res: Response) => {
  const moduleId = String(req.params.moduleId);
  const { isEnabled } = req.valid!.body as ToggleModuleDto;
  const result = await rbacService.setTenantModuleStatus(req.tenant!.id, moduleId, isEnabled);
  AppResponse.ok(result).send(res);
});
