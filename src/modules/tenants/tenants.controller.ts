import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';
import * as billingService from '@/modules/billing/billing.service';
import { getModuleAvailability } from '@/modules/optional-modules/availability';
import * as platformRepo from '@/modules/platform/platform.repository';

import * as importJobs from './member-import-jobs.service';
import type {
  AcceptInviteDto,
  AddMemberDto,
  BulkInviteMembersDto,
  ChangeSlugDto,
  CheckMemberEmailQueryDto,
  CheckSlugQueryDto,
  CreateTenantDto,
  ExecuteMemberImportDto,
  ExportMembersQueryDto,
  ListMembersQueryDto,
  OffboardMemberDto,
  RequestBrandingUploadUrlDto,
  SearchAuditLogsDto,
  TestTenantEmailConfigDto,
  TransferOwnershipDto,
  UpdateMemberDto,
  UpdateMemberRoleDto,
  UpdateMemberStatusDto,
  UpdateTenantBrandingDto,
  UpdateTenantDto,
  UpdateTenantSecurityPolicyDto,
  UpdateTenantSettingsDto,
  UpdateTenantUrlSettingsDto,
  UpsertTenantEmailConfigDto,
  ValidateMemberImportDto,
  VerifyCustomDomainDto,
} from './tenants.dto';
import * as tenantsRepo from './tenants.repository';
import * as tenantsService from './tenants.service';

export const createTenant = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.createTenantOrganization(
    req.user!.id,
    req.valid!.body as CreateTenantDto,
  );
  AppResponse.created(result, 'Tenant organization created successfully').send(res);
});

export const getMyTenants = asyncHandler(async (req: Request, res: Response) => {
  const list = await tenantsService.getUserTenants(req.user!.id);
  AppResponse.ok(list).send(res);
});

export const getMySignupIntent = asyncHandler(async (req: Request, res: Response) => {
  const intent = await tenantsService.getUserSignupIntent(req.user!.id);
  AppResponse.ok(intent).send(res);
});

export const deleteMySignupIntent = asyncHandler(async (req: Request, res: Response) => {
  await tenantsService.clearUserSignupIntent(req.user!.id);
  AppResponse.ok({ cleared: true }).send(res);
});

export const getTenantContext = asyncHandler(async (req: Request, res: Response) => {
  const effective =
    !req.isSupportSession && req.user?.id && req.tenant?.id
      ? await rbacRepo.getEffectivePermissions(req.tenant.id, req.user.id)
      : {
          roles: req.membership?.roles ?? [],
          permissions: req.permissions ?? [],
          provenance: { directRoles: [], groupRoles: [] },
        };

  const isOwner =
    !req.isSupportSession &&
    (req.membership?.roles?.includes('OWNER') ||
      effective.roles?.includes('OWNER') ||
      req.permissions?.includes('*'));

  const businessModules = req.tenant
    ? await getModuleAvailability(req.tenant.id)
    : { leads: false };
  const branding = req.tenant
    ? await tenantsService.getPublicTenantBranding({
        id: req.tenant.id,
        name: req.tenant.name,
      })
    : null;
  const basePermissions = effective.permissions ?? req.permissions ?? [];
  const policyPermissions =
    !req.isSupportSession &&
    !isOwner &&
    businessModules.leads &&
    req.tenant &&
    (req.membership?.roleIds?.length || req.membership?.groupIds?.length)
      ? await pbacService.getPossiblePermissions(
          req.tenant.id,
          req.membership?.roleIds ?? [],
          'leads',
          req.membership?.groupIds ?? [],
        )
      : [];
  const finalPermissions = Array.from(
    new Set([...(isOwner ? ['*'] : []), ...basePermissions, ...policyPermissions]),
  );

  AppResponse.ok({
    tenant: req.tenant,
    branding,
    membership: req.membership,
    permissions: finalPermissions,
    businessModules,
    provenance: effective.provenance,
  }).send(res);
});

export const getTenantMe = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const entitlements = await billingService.getTenantEntitlements(tenantId);

  AppResponse.ok({
    membership: req.membership,
    roles: req.membership?.roles ?? [],
    permissions: req.permissions ?? [],
    modules: entitlements?.effectiveModules ?? [],
    plan: entitlements?.planKey ?? req.tenant?.plan,
    planName: entitlements?.planName,
    subscriptionStatus: entitlements?.subscriptionStatus,
    limits: entitlements?.limits ?? null,
    urlAccess: entitlements?.urlAccess ?? { path: true, subdomain: false, customDomain: false },
    urlMode: entitlements?.urlMode ?? 'path',
    effectiveUrl: entitlements?.effectiveUrl,
    support:
      req.isSupportSession && req.supportSession
        ? {
            id: req.supportSession.id,
            staffId: req.supportSession.staffId,
            mode: req.supportSession.mode,
            scope: req.supportSession.scope,
            expiresAt: req.supportSession.expiresAt,
          }
        : null,
  }).send(res);
});

export const getSupportAccess = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const sessions = await platformRepo.listTenantSupportSessions(tenantId);
  AppResponse.ok(sessions).send(res);
});

export const getTenant = asyncHandler(async (req: Request, res: Response) => {
  const tenant = await tenantsService.getTenantDetails(req.tenant!.id);
  AppResponse.ok(tenant).send(res);
});

export const updateTenant = asyncHandler(async (req: Request, res: Response) => {
  const updated = await tenantsService.updateTenantDetails(
    req.tenant!.id,
    req.valid!.body as UpdateTenantDto,
    req.user?.id,
  );
  AppResponse.ok(updated, 'Tenant updated successfully').send(res);
});

export const changeTenantSlug = asyncHandler(async (req: Request, res: Response) => {
  const { slug } = req.valid!.body as ChangeSlugDto;
  const updated = await tenantsService.updateTenantDetails(req.tenant!.id, { slug }, req.user?.id);
  AppResponse.ok(updated, 'Workspace slug updated successfully').send(res);
});

export const listMembers = asyncHandler(async (req: Request, res: Response) => {
  const members = await tenantsService.listMembers(
    req.tenant!.id,
    req.valid?.query as ListMembersQueryDto,
  );
  AppResponse.ok(members).send(res);
});

export const exportMembers = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.exportMembers(
    req.tenant!.id,
    req.valid?.query as ExportMembersQueryDto,
    req.user?.id,
  );

  if (result.format === 'json') {
    AppResponse.ok(result.data).send(res);
    return;
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.status(200).send(result.data);
});

export const getMember = asyncHandler(async (req: Request, res: Response) => {
  const member = await tenantsService.getMemberDetail(req.tenant!.id, String(req.params.memberId));
  AppResponse.ok(member).send(res);
});

export const addMember = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.addMemberToTenant(
    req.tenant!.id,
    req.user!.id,
    req.valid!.body as AddMemberDto,
  );
  AppResponse.created(result, 'Member added successfully').send(res);
});

export const updateMember = asyncHandler(async (req: Request, res: Response) => {
  const memberId = String(req.params.memberId);
  const updated = await tenantsService.updateMemberDetails(
    req.tenant!.id,
    memberId,
    req.valid!.body as UpdateMemberDto,
    req.user!.id,
  );
  AppResponse.ok(updated, 'Member details updated successfully').send(res);
});

export const removeMember = asyncHandler(async (req: Request, res: Response) => {
  const memberId = String(req.params.memberId);
  await tenantsService.removeMemberFromTenant(req.tenant!.id, req.user!.id, memberId);
  AppResponse.ok({ message: 'Member removed successfully' }).send(res);
});

export const offboardMember = asyncHandler(async (req: Request, res: Response) => {
  const memberId = String(req.params.memberId);
  const result = await tenantsService.offboardTenantMember(
    req.tenant!.id,
    req.user!.id,
    memberId,
    (req.valid?.body ?? {}) as OffboardMemberDto,
  );
  AppResponse.ok(result, result.message).send(res);
});

export const acceptInvitation = asyncHandler(async (req: Request, res: Response) => {
  const { token, tenantId } = req.valid!.body as AcceptInviteDto;
  const result = await tenantsService.acceptTenantInvitation(token, tenantId);
  AppResponse.ok(result, 'Workspace invitation accepted successfully').send(res);
});

export const updateMemberRole = asyncHandler(async (req: Request, res: Response) => {
  const memberId = String(req.params.memberId);
  const { role, validFrom, validTo } = req.valid!.body as UpdateMemberRoleDto;
  const result = await tenantsService.updateMemberRole(
    req.tenant!.id,
    req.user!.id,
    memberId,
    role,
    { validFrom, validTo },
  );
  AppResponse.ok(result).send(res);
});

export const updateMemberStatus = asyncHandler(async (req: Request, res: Response) => {
  const memberId = String(req.params.memberId);
  const { status } = req.valid!.body as UpdateMemberStatusDto;
  const result = await tenantsService.updateTenantMemberStatus(
    req.tenant!.id,
    req.user!.id,
    memberId,
    status,
  );
  AppResponse.ok(result).send(res);
});

export const bulkInviteMembers = asyncHandler(async (req: Request, res: Response) => {
  const { invites } = req.valid!.body as BulkInviteMembersDto;
  const result = await tenantsService.bulkInviteMembers(req.tenant!.id, req.user!.id, invites);
  AppResponse.ok(result, 'Bulk invitations processed').send(res);
});

export const transferOwnership = asyncHandler(async (req: Request, res: Response) => {
  const memberId = String(req.params.memberId);
  const newRole =
    (req.valid?.body as TransferOwnershipDto | undefined)?.newRoleForFormerOwner ?? 'ADMIN';
  const result = await tenantsService.transferTenantOwnership(
    req.tenant!.id,
    req.user!.id,
    memberId,
    newRole,
  );
  AppResponse.ok(result).send(res);
});

export const getTenantAuditTrail = asyncHandler(async (req: Request, res: Response) => {
  const page = Number(req.query?.page) || 1;
  const limit = Number(req.query?.limit) || 50;
  const logs = await tenantsService.getTenantAuditTrail(req.tenant!.id, page, limit);
  AppResponse.ok(logs).send(res);
});

export const searchTenantAuditTrail = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.searchTenantAuditTrail(
    req.tenant!.id,
    req.valid!.body as SearchAuditLogsDto,
  );
  AppResponse.ok(result).send(res);
});

export const getTenantEmailConfig = asyncHandler(async (req: Request, res: Response) => {
  const config = await tenantsService.getTenantEmailConfig(req.tenant!.id);
  AppResponse.ok(config).send(res);
});

export const upsertTenantEmailConfig = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.upsertTenantEmailConfig(
    req.tenant!.id,
    req.user!.id,
    req.valid!.body as UpsertTenantEmailConfigDto,
  );
  AppResponse.ok(result, 'Tenant email configuration saved successfully').send(res);
});

export const deleteTenantEmailConfig = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.deleteTenantEmailConfig(req.tenant!.id, req.user!.id);
  AppResponse.ok(result).send(res);
});

export const testTenantEmailConfig = asyncHandler(async (req: Request, res: Response) => {
  const result = await tenantsService.testTenantEmailConfig(
    req.tenant!.id,
    (req.valid?.body ?? {}) as TestTenantEmailConfigDto,
  );
  AppResponse.ok(result).send(res);
});

export const resolvePublicTenant = asyncHandler(async (req: Request, res: Response) => {
  const slug = (req.query?.slug as string) ?? undefined;
  const domain = (req.query?.domain as string) ?? undefined;
  const host =
    (req.query?.host as string) ??
    (req.query?.domain as string) ??
    (!slug && !domain
      ? (req.headers['x-forwarded-host']?.toString() ?? req.headers.host)
      : undefined);

  const resolved = await tenantsService.resolvePublicTenant({ slug, domain, host });
  if (!resolved) {
    AppResponse.ok(null, 'No workspace found for specified domain or slug').send(res);
    return;
  }
  AppResponse.ok(resolved).send(res);
});

export const getTenantBranding = asyncHandler(async (req: Request, res: Response) => {
  const branding = await tenantsService.getTenantBranding(req.tenant!.id);
  AppResponse.ok(branding).send(res);
});

export const updateTenantBranding = asyncHandler(async (req: Request, res: Response) => {
  const branding = await tenantsService.updateTenantBranding(
    req.tenant!.id,
    req.user!.id,
    req.valid!.body as UpdateTenantBrandingDto,
  );
  AppResponse.ok(branding, 'Workspace branding updated successfully').send(res);
});

export const requestBrandingUploadUrl = asyncHandler(async (req: Request, res: Response) => {
  const post = await tenantsService.generateBrandingUploadUrl(
    req.tenant!.id,
    req.valid!.body as RequestBrandingUploadUrlDto,
  );
  AppResponse.created(post, 'Presigned branding upload URL generated').send(res);
});

export const verifyCustomDomain = asyncHandler(async (req: Request, res: Response) => {
  const isStaff = Boolean(req.staff?.id);
  const bypass =
    isStaff && Boolean((req.valid?.body as VerifyCustomDomainDto | undefined)?.bypassVerification);
  const branding = await tenantsService.verifyTenantCustomDomain(
    req.tenant!.id,
    req.user?.id ?? req.staff?.id ?? 'system',
    bypass,
  );
  AppResponse.ok(branding, 'Custom domain DNS ownership verified successfully').send(res);
});

export const getTenantUrlSettings = asyncHandler(async (req: Request, res: Response) => {
  const settings = await tenantsService.getTenantUrlSettings(req.tenant!.id);
  AppResponse.ok(settings).send(res);
});

export const updateTenantUrlSettings = asyncHandler(async (req: Request, res: Response) => {
  const settings = await tenantsService.updateTenantUrlSettings(
    req.tenant!.id,
    req.user!.id,
    req.valid!.body as UpdateTenantUrlSettingsDto,
  );
  AppResponse.ok(settings, 'Workspace URL settings updated successfully').send(res);
});

export const deleteTenantCustomDomain = asyncHandler(async (req: Request, res: Response) => {
  const settings = await tenantsService.deleteTenantCustomDomain(req.tenant!.id, req.user!.id);
  AppResponse.ok(settings, 'Custom domain removed successfully').send(res);
});

// ─── Real-Time Debounced Availability Checks ─────────────────────────────────

export const checkTenantSlugAvailability = asyncHandler(async (req: Request, res: Response) => {
  const querySlug = (req.valid?.query as Partial<CheckSlugQueryDto> | undefined)?.slug;
  const slug = String(querySlug ?? req.query.slug ?? '')
    .toLowerCase()
    .trim();
  const existing = await tenantsRepo.findTenantBySlug(slug);
  AppResponse.ok({
    slug,
    available: !existing,
  }).send(res);
});

export const checkMemberEmailAvailability = asyncHandler(async (req: Request, res: Response) => {
  const queryEmail = (req.valid?.query as Partial<CheckMemberEmailQueryDto> | undefined)?.email;
  const email = String(queryEmail ?? req.query.email ?? '')
    .toLowerCase()
    .trim();
  const tenantId = req.tenant!.id;

  const existingMember = await tenantsRepo.findMemberByEmail(tenantId, email);
  const isMember = Boolean(existingMember);

  AppResponse.ok({
    email,
    available: !isMember,
    existsInWorkspace: isMember,
  }).send(res);
});

// ─── Typed Workspace Settings & Security Policies ───────────────────────────

export const getTenantSettings = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const settings = await tenantsService.getTenantSettings(tenantId);
  AppResponse.ok(settings).send(res);
});

export const updateTenantSettings = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const body = (req.valid?.body ?? req.body) as UpdateTenantSettingsDto;
  const settings = await tenantsService.updateTenantSettings(tenantId, body, req.user!.id);
  AppResponse.ok(settings, 'Workspace settings updated successfully').send(res);
});

export const getTenantSecurityPolicy = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const policy = await tenantsService.getTenantSecurityPolicy(tenantId);
  AppResponse.ok(policy).send(res);
});

export const updateTenantSecurityPolicy = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const body = (req.valid?.body ?? req.body) as UpdateTenantSecurityPolicyDto;
  const policy = await tenantsService.updateTenantSecurityPolicy(tenantId, body, req.user!.id);
  AppResponse.ok(policy, 'Workspace security policy updated successfully').send(res);
});

// ─── Org Chart & Member Import ───────────────────────────────────────────────

export const getTenantOrgChart = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const chart = await tenantsService.getTenantOrgChart(tenantId);
  AppResponse.ok(chart, 'Workspace organizational hierarchy retrieved').send(res);
});

export const validateMemberImport = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const body = (req.valid?.body ?? req.body) as Partial<ValidateMemberImportDto> | undefined;
  const rows = body?.rows ?? [];
  const result = await tenantsService.validateMemberImport(tenantId, rows);
  AppResponse.ok(result, 'Import preview validated').send(res);
});

export const queueMemberImport = asyncHandler(async (req: Request, res: Response) => {
  const job = await importJobs.queueMemberImport(
    req.tenant!.id,
    req.user!.id,
    req.valid?.body as ExecuteMemberImportDto,
  );
  new AppResponse(202, job, 'Member import queued').send(res);
});

export const getMemberImportJob = asyncHandler(async (req: Request, res: Response) => {
  const jobId = String(
    (req.valid?.params as { jobId?: string } | undefined)?.jobId ?? req.params.jobId,
  );
  const job = await importJobs.getMemberImportJob(req.tenant!.id, req.user!.id, jobId);
  AppResponse.ok(job).send(res);
});

export const executeMemberImport = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const body = (req.valid?.body ?? req.body) as Partial<ExecuteMemberImportDto> | undefined;
  const rows = body?.rows ?? [];
  const sendInviteEmails = body?.sendInviteEmails ?? true;
  const result = await tenantsService.executeMemberImport(
    tenantId,
    req.user!.id,
    rows,
    sendInviteEmails,
  );
  AppResponse.ok(result, 'Member batch imported successfully').send(res);
});
