import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { getClientIp } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import {
  evaluatePlatformPolicies,
  getPlatformPolicies,
} from '@/modules/access/pbac/platform-policy.service';
import type {
  DisableTwoFactorDto,
  EnableTwoFactorDto,
  VerifyTwoFactorChallengeDto,
} from '@/modules/identity/auth/auth.dto';
import * as platform2FaService from '@/modules/platform/identity/platform-2fa.service';
import { completeStaffPasswordReset as completeReset } from '@/modules/platform/identity/staff-password-reset.service';
import { revokeStaffSessions } from '@/modules/platform/identity/staff-sessions.repository';
import * as tenantsService from '@/modules/tenants/tenants.service';

import { getPlatformSummary } from './platform-summary.service';
import type {
  AcceptStaffInviteDto,
  ActivateTenantDto,
  ApproveTenantDatabaseOperationDto,
  ChangePlatformPasswordDto,
  CloseTenantDto,
  CompleteStaffPasswordResetDto,
  CreatePlatformRoleDto,
  CreateStaffDto,
  EndSupportSessionDto,
  ExecuteTenantDatabaseOperationDto,
  InviteStaffDto,
  ListPlatformTenantsQueryDto,
  ListStaffQueryDto,
  ListSupportSessionsQueryDto,
  ListTenantDatabasesQueryDto,
  LoginStaffDto,
  MigrateTenantDatabaseDto,
  ProvisionTenantDto,
  QueryPlatformAuditLogsDto,
  ResetStaffPasswordDto,
  RetryProvisioningDto,
  StaffAvatarUploadUrlDto,
  StartSupportSessionDto,
  SuspendStaffDto,
  SuspendTenantDto,
  UpdatePlatformProfileDto,
  UpdatePlatformRoleDto,
  UpdatePlatformTenantDto,
  UpdatePlatformTenantSubscriptionDto,
  UpdateStaffDto,
} from './platform.dto';
import { PLATFORM_PERMISSIONS } from './platform.permissions';
import * as platformRepo from './platform.repository';
import * as service from './platform.service';

// ==========================================
// 1. Staff Authentication & Handlers
// ==========================================

export const login = asyncHandler(async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const userAgent = req.headers['user-agent'];
  const result = await service.loginStaff(
    req.valid?.body as LoginStaffDto,
    ip,
    userAgent,
    req.id ? String(req.id) : undefined,
  );

  if ('twoFactorRequired' in result) {
    AppResponse.ok(result, 'Two-factor authentication is required').send(res);
    return;
  }

  res.cookie('platform_staff_token', result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 5 * 60 * 1000,
  });
  // Omit raw JWT token from the JSON body to prevent exposure to JavaScript
  AppResponse.ok({ enrollmentRequired: true }, 'Two-factor enrollment is required').send(res);
});

export const verifyTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const userAgent = req.headers['user-agent'];
  const { challengeToken, code } = req.valid!.body as VerifyTwoFactorChallengeDto;
  const result = await platform2FaService.verifyPlatformTwoFactorChallenge(
    challengeToken,
    code,
    ip,
    userAgent,
    req.id ? String(req.id) : undefined,
  );

  res.cookie('platform_staff_token', result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 1000,
  });
  // Omit raw JWT token from the JSON body to prevent exposure to JavaScript
  AppResponse.ok({ staff: result.staff }, 'Platform staff authenticated successfully').send(res);
});

export const setupTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const result = await platform2FaService.setupPlatformTwoFactor(req.staff!.id);
  AppResponse.ok(result, 'TOTP secret generated successfully').send(res);
});

export const enableTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const { code } = req.valid!.body as EnableTwoFactorDto;
  const result = await platform2FaService.enablePlatformTwoFactor(req.staff!.id, code);
  AppResponse.ok(result, result.message).send(res);
});

export const disableTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const { password, code } = req.valid!.body as DisableTwoFactorDto;
  const result = await platform2FaService.disablePlatformTwoFactor(req.staff!.id, password, code);
  AppResponse.ok(result, result.message).send(res);
});

export const getTwoFactorStatus = asyncHandler(async (req: Request, res: Response) => {
  const result = await platform2FaService.getPlatformTwoFactorStatus(req.staff!.id);
  AppResponse.ok(result, 'Platform staff 2FA status retrieved').send(res);
});

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  const capabilities: Record<string, boolean> = {};
  if (req.staff?.id && req.staff?.roleId) {
    const checkedPerms = [
      PLATFORM_PERMISSIONS.TENANTS_SUSPEND,
      PLATFORM_PERMISSIONS.TENANTS_MANAGE,
      PLATFORM_PERMISSIONS.TENANTS_DELETE,
    ];
    for (const perm of checkedPerms) {
      try {
        const bound = await getPlatformPolicies(req.staff.id, req.staff.roleId, perm);
        if (bound.length === 0) {
          capabilities[perm] = true;
        } else if (
          bound.some(
            (p) => p.conditions && typeof p.conditions === 'object' && 'always' in p.conditions,
          )
        ) {
          capabilities[perm] = evaluatePlatformPolicies(bound, req.staff.id);
        } else {
          const hasGlobalDeny = bound.some(
            (p) =>
              p.effect === 'deny' &&
              (!p.conditions || Object.keys(p.conditions as Record<string, unknown>).length === 0),
          );
          capabilities[perm] = !hasGlobalDeny;
        }
      } catch {
        capabilities[perm] = true;
      }
    }
  }

  AppResponse.ok({
    ...req.staff,
    capabilities,
    security: { secureStaffRecovery: true, mandatoryMfa: true },
  }).send(res);
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.updateStaffProfile(
    req.staff!.id,
    req.valid?.body as UpdatePlatformProfileDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Profile updated successfully').send(res);
});

export const getStaffAvatarUploadUrl = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getStaffAvatarUploadUrl(
    req.staff!.id,
    req.valid?.body as StaffAvatarUploadUrlDto,
  );
  AppResponse.ok(result, 'Avatar upload URL generated').send(res);
});

export const changePassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.changeStaffPassword(
    req.staff!.id,
    req.valid?.body as ChangePlatformPasswordDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Password changed successfully').send(res);
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  await revokeStaffSessions(req.staff!.id, req.staffSessionId);
  res.clearCookie('platform_staff_token');
  AppResponse.ok({ success: true }, 'Logged out from platform').send(res);
});

export const listStaff = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listStaff(req.valid?.query as ListStaffQueryDto);
  AppResponse.ok(result).send(res);
});

export const checkStaffEmailAvailability = asyncHandler(async (req: Request, res: Response) => {
  const queryEmail = (req.valid?.query as { email?: string } | undefined)?.email;
  const email = String(queryEmail ?? req.query.email ?? '')
    .toLowerCase()
    .trim();
  const existing = await platformRepo.findStaffByEmail(email);
  AppResponse.ok({
    email,
    available: !existing,
  }).send(res);
});

export const getStaff = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getStaffById(req.params.id as string);
  AppResponse.ok(result).send(res);
});

export const createStaff = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.createStaff(
    req.staff!,
    req.valid?.body as CreateStaffDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.created(result, 'Platform staff member created successfully').send(res);
});

export const inviteStaff = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.inviteStaff(
    req.staff!,
    req.valid?.body as InviteStaffDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.created(result, 'Platform staff invitation sent successfully').send(res);
});

export const acceptStaffInvite = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.acceptStaffInvite(
    req.valid?.body as AcceptStaffInviteDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Staff invitation accepted and account activated successfully').send(res);
});

export const resendStaffInvite = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.resendStaffInvite(
    req.staff!,
    req.params.id as string,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform staff invitation resent successfully').send(res);
});

export const revokeStaffInvite = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.revokeStaffInvite(
    req.staff!,
    req.params.id as string,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform staff invitation revoked successfully').send(res);
});

export const updateStaff = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.updateStaff(
    req.staff!,
    req.params.id as string,
    req.valid?.body as UpdateStaffDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform staff member updated successfully').send(res);
});

export const suspendStaff = asyncHandler(async (req: Request, res: Response) => {
  const reason = (req.valid?.body as SuspendStaffDto | undefined)?.reason;
  const result = await service.suspendStaff(
    req.staff!,
    req.params.id as string,
    reason,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform staff account suspended successfully').send(res);
});

export const activateStaff = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.activateStaff(
    req.staff!.id,
    req.params.id as string,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform staff account activated successfully').send(res);
});

export const resetStaffPassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.resetStaffPassword(
    req.staff!.id,
    req.params.id as string,
    req.valid?.body as ResetStaffPasswordDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, result.message).send(res);
});

export const completeStaffPasswordReset = asyncHandler(async (req: Request, res: Response) => {
  const result = await completeReset(
    req.valid!.body as CompleteStaffPasswordResetDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, result.message).send(res);
});

// ==========================================
// 2. Roles & Permissions Handlers
// ==========================================

export const listRoles = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.listRoles();
  AppResponse.ok(result).send(res);
});

export const getRole = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getRoleById(req.params.id as string);
  AppResponse.ok(result).send(res);
});

export const createRole = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.createRole(
    req.staff!.id,
    req.valid?.body as CreatePlatformRoleDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.created(result, 'Platform role created successfully').send(res);
});

export const updateRole = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.updateRole(
    req.staff!.id,
    req.params.id as string,
    req.valid?.body as UpdatePlatformRoleDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform role updated successfully').send(res);
});

export const deleteRole = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.deleteRole(
    req.staff!.id,
    req.params.id as string,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Platform role deleted successfully').send(res);
});

export const listPermissions = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.listPermissions();
  AppResponse.ok(result).send(res);
});

// ==========================================
// 3. Support Sessions Handlers
// ==========================================

export const startSupportSession = asyncHandler(async (req: Request, res: Response) => {
  if (req.isSupportSession) {
    throw AppError.forbidden('Nested impersonation is strictly prohibited');
  }
  const result = await service.startSupportSession(
    req.staff!,
    req.params.id as string,
    req.valid?.body as StartSupportSessionDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.created(result, 'Tenant support session initiated and audited').send(res);
});

export const enterSupportSession = asyncHandler(async (req: Request, res: Response) => {
  if (req.isSupportSession) {
    throw AppError.forbidden('Nested impersonation is strictly prohibited');
  }
  const result = await service.enterSupportSession(
    req.staff!.id,
    req.params.id as string,
    req.id ? String(req.id) : undefined,
    req.isSupportSession,
  );
  AppResponse.ok(result, 'Support session entered successfully').send(res);
});

export const endSupportSession = asyncHandler(async (req: Request, res: Response) => {
  const outcome = (req.valid?.body as EndSupportSessionDto | undefined)?.outcome;
  const result = await service.endSupportSession(
    req.staff!,
    req.params.id as string,
    outcome,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant support session terminated').send(res);
});

export const listSupportSessions = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listSupportSessions(req.valid?.query as ListSupportSessionsQueryDto);
  AppResponse.ok(result).send(res);
});

// ==========================================
// 4. Audit Log Queries
// ==========================================

export const queryAuditLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.queryAuditLogs(
    req.valid?.query as QueryPlatformAuditLogsDto,
    req.staff ? { staffId: req.staff.id, roleKey: req.staff.roleKey } : undefined,
  );
  AppResponse.ok(result).send(res);
});

export const exportAuditLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.exportAuditLogsCsv(
    req.valid?.query as QueryPlatformAuditLogsDto,
    req.staff ? { staffId: req.staff.id, roleKey: req.staff.roleKey } : undefined,
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.send(result.content);
});

export const verifyPlatformAuditChain = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.verifyPlatformAuditChain();
  AppResponse.ok(result, 'Platform audit log hash chain verification completed').send(res);
});

export const verifyPlatformTenantAuditChain = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId as string;
  const { verifyAuditChain } = await import('@/modules/audit/audit.service');
  const result = await verifyAuditChain(tenantId);
  AppResponse.ok(result, 'Audit log cryptographic chain verification completed').send(res);
});

// ==========================================
// 5. Tenant Oversight & Provisioning Handlers
// ==========================================

export const listTenants = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listTenants(req.valid?.query as ListPlatformTenantsQueryDto);
  AppResponse.ok(result).send(res);
});

export const listTenantOptions = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as { search?: string; page?: string; limit?: string };
  const result = await service.listTenantOptions({
    search: typeof query.search === 'string' ? query.search : undefined,
    page: query.page ? Number(query.page) : undefined,
    limit: query.limit ? Number(query.limit) : undefined,
  });
  AppResponse.ok(result).send(res);
});

export const getTenant = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getTenantById(req.params.id as string, req.staff!);
  AppResponse.ok(result).send(res);
});

export const listTenantMembers = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listTenantMembers(req.params.id as string);
  AppResponse.ok(result).send(res);
});

export const listTenantMemberOptions = asyncHandler(async (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const result = await service.listTenantMemberOptions(req.params.id as string, search);
  AppResponse.ok(result).send(res);
});

export const provisionTenant = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.provisionTenant(
    req.staff!.id,
    req.valid?.body as ProvisionTenantDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.created(result, 'Tenant workspace provisioned successfully').send(res);
});

export const updateTenant = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.updateTenant(
    req.staff!.id,
    req.params.id as string,
    req.valid?.body as UpdatePlatformTenantDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant workspace updated successfully').send(res);
});

export const suspendTenant = asyncHandler(async (req: Request, res: Response) => {
  const { reason } = req.valid!.body as SuspendTenantDto;
  const result = await service.suspendTenant(
    req.staff!.id,
    req.params.id as string,
    reason,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant workspace suspended').send(res);
});

export const activateTenant = asyncHandler(async (req: Request, res: Response) => {
  const reason = (req.valid?.body as ActivateTenantDto | undefined)?.reason;
  const result = await service.activateTenant(
    req.staff!.id,
    req.params.id as string,
    reason,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant workspace reactivated').send(res);
});

export const retryTenantProvisioning = asyncHandler(async (req: Request, res: Response) => {
  const reason = (req.valid?.body as RetryProvisioningDto | undefined)?.reason;
  const result = await service.retryTenantProvisioning(
    req.staff!.id,
    req.params.id as string,
    reason,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant provisioning workflow retried successfully').send(res);
});

export const closeTenant = asyncHandler(async (req: Request, res: Response) => {
  const { reason } = req.valid!.body as CloseTenantDto;
  const result = await service.closeTenant(
    req.staff!.id,
    req.params.id as string,
    reason,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant workspace closed successfully').send(res);
});

export const getTenantSubscription = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getTenantSubscription(req.params.id as string);
  AppResponse.ok(result).send(res);
});

export const updateTenantSubscription = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.updateTenantSubscription(
    req.staff!.id,
    req.params.id as string,
    req.valid?.body as UpdatePlatformTenantSubscriptionDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant subscription updated successfully').send(res);
});

// ==========================================
// 6. Tenant Dedicated Database Lifecycle Handlers
// ==========================================

export const migrateTenantDatabase = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.migrateTenantToDedicated(
    req.staff!.id,
    req.params.id as string,
    req.valid?.body as MigrateTenantDatabaseDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant successfully migrated to dedicated database cluster').send(res);
});

export const rollbackTenantDatabase = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.rollbackTenantToShared(
    req.staff!.id,
    req.params.id as string,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant successfully rolled back to shared database').send(res);
});

export const getTenantDatabaseHealth = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getTenantDatabaseHealth(req.params.id as string);
  AppResponse.ok(result, 'Tenant database health check completed').send(res);
});

export const getDatabasePoolStats = asyncHandler(async (_req: Request, res: Response) => {
  const result = service.getDatabasePoolStats();
  AppResponse.ok(result, 'Dedicated database connection pools statistics retrieved').send(res);
});

export const overrideTenantUrlSettings = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.overrideTenantUrlSettings(
    req.params.id as string,
    req.staff!.id,
    req.valid?.body as Parameters<typeof tenantsService.overrideTenantUrlSettings>[2],
  );
  AppResponse.ok(result, 'Tenant URL settings overridden successfully').send(res);
});

export const listTenantDatabases = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listTenantDatabases(req.valid?.query as ListTenantDatabasesQueryDto);
  AppResponse.ok(result).send(res);
});

export const executeTenantDatabaseOperation = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.executeTenantDatabaseOperation(
    req.staff!.id,
    req.params.id as string,
    req.valid?.body as ExecuteTenantDatabaseOperationDto,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Tenant database operation initiated successfully').send(res);
});

export const getTenantDbOperation = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getTenantDbOperation(req.params.opId as string);
  AppResponse.ok(result, 'Database operation retrieved successfully').send(res);
});

export const listTenantDbOperations = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listTenantDbOperations(req.params.id as string);
  AppResponse.ok(result, 'Tenant database operations retrieved successfully').send(res);
});

export const approveTenantDbOperation = asyncHandler(async (req: Request, res: Response) => {
  const reason =
    (req.valid?.body as ApproveTenantDatabaseOperationDto | undefined)?.reason ??
    'Approved by operator';
  const result = await service.approveTenantDbOperation(
    req.params.opId as string,
    req.staff!.id,
    reason,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Database operation approved successfully').send(res);
});

export const cancelTenantDbOperation = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.cancelTenantDbOperation(
    req.params.opId as string,
    req.staff!.id,
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Database operation cancelled successfully').send(res);
});

export const summary = asyncHandler(async (req: Request, res: Response) => {
  if (!req.staff) throw AppError.unauthorized('Platform staff authentication required');
  res.json(AppResponse.ok(await getPlatformSummary(req.staff), 'Platform summary'));
});
