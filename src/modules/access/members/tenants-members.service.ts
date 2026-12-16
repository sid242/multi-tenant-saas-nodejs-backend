import { randomUUID } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import { z } from 'zod';

import { env } from '@/config/env';
import { logger } from '@/config/logger';
import {
  tenantMembers,
  userGroupMembers,
  type PublicUser,
  type TenantMember,
} from '@/db/schema/index';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { passwordHasher as bcrypt } from '@/lib/password-hasher';
import {
  assertTenantGroupMembershipGrantable,
  assertTenantRoleGrantable,
} from '@/modules/access/groups/groups.service';
import {
  assertResourcePolicyGranted,
  enforceProposedResource,
} from '@/modules/access/pbac/context/pbac.resource-scope';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';
import * as rbacService from '@/modules/access/rbac/rbac.service';
import { canonicalTenantRoleKey } from '@/modules/access/rbac/role-keys';
import * as auditRepo from '@/modules/audit/audit.repository';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import * as billingService from '@/modules/billing/billing.service';
import * as filesRepo from '@/modules/files/files.repository';
import * as authRepo from '@/modules/identity/auth/auth.repository';
import {
  createMagicLinkToken,
  issueTokens,
  verifyAndConsumeTargetedInviteToken,
} from '@/modules/identity/sessions/tokens';
import * as assignmentsService from '@/modules/organization/assignments/assignments.service';
import * as hierarchyService from '@/modules/organization/hierarchy/hierarchy.service';
import {
  assertPrimaryScopesGrantable,
  resolveAndAssertPrimaryScopes,
} from '@/modules/organization/member-scopes/member-scopes.service';
import * as orgService from '@/modules/organization/org.service';
import { buildTenantUrl } from '@/modules/tenants/tenant-url.service';
import {
  addMemberDto,
  type AddMemberDto,
  type BulkInviteItemDto,
  type ExportMembersQueryDto,
  type ListMembersQueryDto,
  type OffboardMemberDto,
  type UpdateMemberDto,
} from '@/modules/tenants/tenants.dto';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';
import { emailQueue } from '@/queues/index';
import { disconnectWorkspaceMember } from '@/sockets/emitter';

/**
 * Lists members.
 */
export async function listMembers(tenantId: string, filters?: ListMembersQueryDto) {
  if (filters && Object.keys(filters).length > 0) {
    return tenantsRepo.findTenantMembersPaginated(tenantId, filters);
  }
  return tenantsRepo.findTenantMembers(tenantId);
}

/**
 * Exports members.
 */
export async function exportMembers(
  tenantId: string,
  options?: ExportMembersQueryDto,
  actorUserId?: string,
) {
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant) throw AppError.notFound('Tenant not found');

  await assertResourcePolicyGranted(tenantId, 'members', getTableColumns(tenantMembers), 'export');

  const members = await tenantsRepo.findTenantMembers(tenantId);
  const filtered =
    options?.status && options.status !== 'ALL'
      ? members.filter((m) => m.status === options.status)
      : members;

  if (actorUserId) {
    await auditRepo.createAuditLog({
      tenantId,
      action: 'MEMBER.EXPORTED',
      entityType: 'TenantMember',
      entityId: tenantId,
      actorType: 'USER',
      actorUserId,
      metadata: {
        count: filtered.length,
        format: options?.format ?? 'csv',
      },
    });
  }

  if (options?.format === 'json') {
    return { format: 'json' as const, data: filtered, filename: `members-${tenant.slug}.json` };
  }

  const headers = [
    'Member ID',
    'First Name',
    'Last Name',
    'Email',
    'Role',
    'Status',
    'Member Code',
    'Job Title',
    'Department',
    'Location',
    'Employment Type',
    'Work Email',
    'Joined Date',
  ];

  const escapeCsv = (val: unknown): string => {
    if (val === null || val === undefined) return '""';
    let str = String(val);
    // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = filtered.map((m) => [
    escapeCsv(m.id),
    escapeCsv(m.firstName),
    escapeCsv(m.lastName),
    escapeCsv(m.email),
    escapeCsv(m.role),
    escapeCsv(m.status),
    escapeCsv(m.memberCode ?? ''),
    escapeCsv(m.jobTitle ?? ''),
    escapeCsv(m.department ?? ''),
    escapeCsv(m.location ?? ''),
    escapeCsv(m.employmentType ?? ''),
    escapeCsv(m.workEmail ?? ''),
    escapeCsv(m.joinedAt ? new Date(m.joinedAt).toISOString() : ''),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  const filename = `members-${tenant.slug}-${new Date().toISOString().split('T')[0]}.csv`;

  return { format: 'csv' as const, data: csvContent, filename };
}

/**
 * Retrieves member detail.
 */
export async function getMemberDetail(tenantId: string, memberId: string) {
  const member = await tenantsRepo.findTenantMemberDetail(tenantId, memberId);
  if (!member) throw AppError.notFound('Tenant member not found');
  return member;
}

/**
 * Updates member details.
 */
export async function updateMemberDetails(
  tenantId: string,
  memberId: string,
  data: UpdateMemberDto,
  operatorUserId?: string,
) {
  const member = await tenantsRepo.findTenantMemberById(memberId);
  if (!member || member.tenantId !== tenantId) {
    throw AppError.notFound('Member not found in this tenant');
  }

  if (data.primaryDepartmentId) {
    await orgService.validateDepartmentBelongsToTenant(tenantId, data.primaryDepartmentId);
  }
  if (data.shiftId) {
    await orgService.validateShiftBelongsToTenant(tenantId, data.shiftId);
  }

  if (operatorUserId) {
    await assertPrimaryScopesGrantable(tenantId, operatorUserId, {
      departmentId: data.primaryDepartmentId,
      shiftId: data.shiftId,
    });
  }

  if (data.managerMemberId !== undefined) {
    await hierarchyService.setManager(tenantId, memberId, data.managerMemberId);
  }

  const updates = {
    ...(data.phone !== undefined ? { phone: data.phone } : {}),
    ...(data.memberCode !== undefined ? { memberCode: data.memberCode } : {}),
    ...(data.jobTitle !== undefined ? { jobTitle: data.jobTitle } : {}),
    ...(data.department !== undefined ? { department: data.department } : {}),
    ...(data.primaryDepartmentId !== undefined
      ? { primaryDepartmentId: data.primaryDepartmentId }
      : {}),
    ...(data.shiftId !== undefined ? { shiftId: data.shiftId } : {}),
    ...(data.location !== undefined ? { location: data.location } : {}),
    ...(data.employmentType !== undefined ? { employmentType: data.employmentType } : {}),
    ...(data.startDate !== undefined ? { startDate: data.startDate } : {}),
    ...(data.endDate !== undefined ? { endDate: data.endDate } : {}),
    ...(data.workEmail !== undefined ? { workEmail: data.workEmail } : {}),
    ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
  };

  await enforceProposedResource('members', {
    ...member,
    ...updates,
    ...(data.managerMemberId !== undefined ? { managerMemberId: data.managerMemberId } : {}),
    tenantId,
  });

  const updated = await tenantsRepo.updateTenantMemberMetadata(tenantId, memberId, updates);

  if (data.primaryDepartmentId !== undefined || data.shiftId !== undefined) {
    await hierarchyService.bumpTenantActorContextVersion(tenantId);
  }

  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: 'MEMBER.UPDATED',
    entityType: 'TenantMember',
    entityId: memberId,
    metadata: { changes: data },
  });

  return updated;
}

/**
 * Adds member to tenant.
 */
export async function addMemberToTenant(
  tenantId: string,
  operatorUserId: string,
  payload: string | AddMemberDto,
  explicitRoleName?: string,
  sendInviteEmail = true,
): Promise<{
  member: TenantMember;
  role: string;
  inviteToken?: string;
  inviteUrl?: string;
  message?: string;
}> {
  const dto: AddMemberDto = addMemberDto.parse(
    typeof payload === 'string'
      ? { email: payload, role: explicitRoleName || rbacService.SYSTEM_ROLES.MEMBER }
      : payload,
  );

  // Find target role (either custom tenant role or system role)
  const roleId = dto.roleId;
  let matchedRole;

  if (roleId) {
    matchedRole = await rbacRepo.findRoleById(roleId);
  } else {
    const roleName = dto.role || explicitRoleName || rbacService.SYSTEM_ROLES.MEMBER;
    const availableRoles = await rbacRepo.findRolesByTenant(tenantId);
    matchedRole = availableRoles.find((r) => r.name.toLowerCase() === roleName.toLowerCase());
  }

  if (
    !matchedRole ||
    (matchedRole.tenantId && matchedRole.tenantId !== tenantId) ||
    !matchedRole.isActive
  ) {
    throw AppError.badRequest('Invalid workspace role specified for member');
  }
  const roleCode = canonicalTenantRoleKey(matchedRole);
  if (roleCode === rbacService.SYSTEM_ROLES.OWNER) {
    throw AppError.forbidden('Assign ownership through the workspace ownership transfer');
  }
  const isBaseRole =
    matchedRole.tenantId === null &&
    (roleCode === rbacService.SYSTEM_ROLES.MEMBER || roleCode === rbacService.SYSTEM_ROLES.VIEWER);
  if (!isBaseRole) {
    const operator = await rbacService.resolveUserPermissions(tenantId, operatorUserId);
    if (
      !operator.permissions.includes('*') &&
      !operator.permissions.includes('roles:assign') &&
      !operator.roles.includes(rbacService.SYSTEM_ROLES.OWNER)
    ) {
      throw AppError.forbidden('Permission to assign this workspace role is required');
    }
    await assertTenantRoleGrantable(tenantId, operatorUserId, matchedRole);
  }

  const uniqueGroupIds = Array.from(new Set(dto.groupIds ?? []));
  for (const groupId of uniqueGroupIds) {
    await assertTenantGroupMembershipGrantable(tenantId, groupId, operatorUserId);
  }

  const orgDefaults = await memberOrgDefaults(tenantId, operatorUserId, tenantDb());
  const { primaryDepartmentId, shiftId } = await resolveAndAssertPrimaryScopes(
    tenantId,
    operatorUserId,
    {
      primaryDepartmentId: dto.primaryDepartmentId,
      shiftId: dto.shiftId,
      departmentLabel: dto.department,
      defaultDepartmentId: orgDefaults.departmentId,
      defaultShiftId: orgDefaults.shiftId,
    },
  );
  await validateOrgScope(tenantId, { departmentId: primaryDepartmentId, shiftId }, tenantDb());

  const normalizedEmail = dto.email.toLowerCase().trim();
  let targetUser = await authRepo.findByEmail(normalizedEmail);
  let isNewUser = false;

  // 1. Immediately reject if target user is already an active member of this tenant
  if (targetUser) {
    const existing = await tenantsRepo.findTenantMember(tenantId, targetUser.id);
    if (existing && existing.status === 'ACTIVE') {
      throw AppError.conflict('User is already a member of this tenant');
    }
  }

  // 2. Enforce SaaS Plan Seat Limits before provisioning new accounts or invites
  await billingService.enforceLimit(tenantId, 'maxMembers');

  if (!targetUser) {
    // Automatically provision account in PENDING_VERIFICATION so the invitee can join seamlessly
    const dummyHash = await bcrypt.hash(randomUUID(), 12);
    const defaultNamePart = normalizedEmail.split('@')[0] || 'Member';
    const firstName =
      dto.firstName?.trim() || defaultNamePart.charAt(0).toUpperCase() + defaultNamePart.slice(1);
    const lastName = dto.lastName?.trim() || 'Member';

    const created = await authRepo.createUser({
      email: normalizedEmail,
      firstName,
      lastName,
      passwordHash: dummyHash,
    });
    targetUser = await authRepo.findById(created.id);
    isNewUser = true;
  }

  if (!targetUser) {
    throw AppError.internal('Failed to provision user for invitation');
  }

  const existing = await tenantsRepo.findTenantMember(tenantId, targetUser.id);

  let member: TenantMember;
  if (existing) {
    if (existing.status === 'SUSPENDED') {
      throw AppError.badRequest(
        'This member is currently suspended. Reactivate their membership status instead of re-inviting.',
      );
    }
    await enforceProposedResource('members', {
      ...existing,
      status: 'INVITED',
      primaryDepartmentId,
      shiftId,
      departmentId: primaryDepartmentId,
      tenantId,
    });
    const updated = await tenantsRepo.updateTenantMemberMetadata(tenantId, existing.id, {
      status: 'INVITED',
      memberCode: dto.memberCode?.trim() ?? existing.memberCode,
      phone: dto.phone?.trim() ?? existing.phone,
      jobTitle: dto.jobTitle?.trim() ?? existing.jobTitle,
      department: dto.department?.trim() ?? existing.department,
      primaryDepartmentId,
      shiftId,
      invitedAt: new Date(),
      deletedAt: null,
    });
    member = updated ?? existing;
  } else {
    await enforceProposedResource('members', {
      tenantId,
      status: 'INVITED',
      primaryDepartmentId,
      shiftId,
      departmentId: primaryDepartmentId,
    });
    member = await tenantsRepo.addTenantMember({
      tenantId,
      userId: targetUser.id,
      status: 'INVITED',
      memberCode: dto.memberCode?.trim() ?? null,
      phone: dto.phone?.trim() ?? null,
      jobTitle: dto.jobTitle?.trim() ?? null,
      department: dto.department?.trim() ?? null,
      primaryDepartmentId,
      shiftId,
      invitedAt: new Date(),
    });
  }

  await rbacRepo.assignRoleToMember(member.id, matchedRole.id);

  // If user groups were provided, validate tenant ownership and associate them with tenantId
  if (uniqueGroupIds.length > 0) {
    for (const groupId of uniqueGroupIds) {
      await tenantDb()
        .insert(userGroupMembers)
        .values({
          tenantId,
          groupId,
          userId: targetUser.id,
        })
        .onConflictDoNothing();
    }
  }

  await rbacService.invalidateRbacCache(tenantId, targetUser.id);

  const expirationHours = dto.expiresInHours ?? 48;
  const inviteToken = await createMagicLinkToken(targetUser.id, expirationHours * 3600, tenantId);
  const tenant = await tenantsRepo.findTenantById(tenantId);

  const inviteUrl = await buildTenantUrl(
    tenantId,
    `/accept-invite?token=${inviteToken}&tenant=${tenantId}`,
  );

  if (sendInviteEmail) {
    await emailQueue.add(
      'tenant-invite',
      {
        to: targetUser.email,
        name: [targetUser.firstName, targetUser.lastName].filter(Boolean).join(' ') || 'Member',
        tenantName: tenant?.name ?? 'Workspace',
        roleName: matchedRole.name,
        token: inviteToken,
        inviteUrl,
        tenantId,
        message: dto.message,
      },
      { jobId: `invite-${tenantId}-${targetUser.id}-${Date.now()}` },
    );
  }

  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: isNewUser ? 'MEMBER.INVITED' : 'MEMBER.ADDED',
    entityType: 'TenantMember',
    entityId: member.id,
    metadata: { addedUserEmail: normalizedEmail, role: matchedRole.name, isNewUser },
  });

  const detail = await tenantsRepo.findTenantMemberDetail(tenantId, member.id);
  const fullName =
    [targetUser.firstName, targetUser.lastName].filter(Boolean).join(' ').trim() || '';
  const enrichedMember = {
    ...member,
    primaryDepartmentName: detail?.primaryDepartmentName ?? null,
    shiftName: detail?.shiftName ?? null,
    managerMemberName: detail?.managerMemberName ?? null,
    firstName: detail?.user?.firstName ?? targetUser.firstName ?? '',
    lastName: detail?.user?.lastName ?? targetUser.lastName ?? '',
    name: detail?.user?.name || fullName,
    email: detail?.user?.email ?? targetUser.email,
    role: matchedRole.name,
    roleId: matchedRole.id,
  };

  const exposeDev = Boolean(env.EXPOSE_DEV_TOKENS) && process.env.NODE_ENV !== 'production';

  return {
    member: enrichedMember,
    role: matchedRole.name,
    inviteUrl: exposeDev ? inviteUrl : undefined,
    message: sendInviteEmail
      ? `Invitation successfully sent to ${normalizedEmail}`
      : 'Invitation prepared',
  };
}

/**
 * Accepts tenant invitation.
 */
export async function acceptTenantInvitation(
  token: string,
  expectedTenantId?: string,
): Promise<{
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  activeTenantId?: string;
}> {
  const { userId, target: boundTenantId } = await verifyAndConsumeTargetedInviteToken(token);

  if (!boundTenantId) {
    throw AppError.badRequest('Invitation token is not bound to a workspace');
  }

  // If the caller provided expectedTenantId, ensure consistency with the token's bound workspace
  if (expectedTenantId && boundTenantId !== expectedTenantId) {
    throw AppError.forbidden('Invitation token does not belong to the requested workspace');
  }

  const targetTenantId = boundTenantId;

  const userRecord = await authRepo.findById(userId);
  if (!userRecord || userRecord.deletedAt) {
    throw AppError.unauthorized('User not found');
  }

  if (userRecord.status === 'SUSPENDED' || userRecord.status === 'DEACTIVATED') {
    throw AppError.forbidden(`Account is ${userRecord.status.toLowerCase()}`);
  }

  let finalUser: PublicUser | null = null;
  // Activate user if pending verification
  if (!userRecord.emailVerifiedAt || userRecord.status === 'PENDING_VERIFICATION') {
    finalUser = await authRepo.markEmailVerified(userRecord.id);
  }

  if (!finalUser) {
    finalUser = await authRepo.findPublicUserById(userRecord.id);
  }

  if (!finalUser) {
    throw AppError.internal('Failed to retrieve user status');
  }

  // Activate ONLY the target tenant membership for this user (never activate memberships across other tenants)
  const memberships = await tenantsRepo.findMembershipsByUserId(userId);
  let activeTenantId: string | undefined = undefined;
  let targetMembershipFound = false;

  for (const m of memberships) {
    if (m.tenantId === targetTenantId) {
      targetMembershipFound = true;
      if (m.status === 'INVITED') {
        await tenantsRepo.updateTenantMemberStatus(m.tenantId, m.id, 'ACTIVE');
        await rbacService.invalidateRbacCache(m.tenantId, userId);
      }
      activeTenantId = m.tenantId;
    }
  }

  if (!targetMembershipFound) {
    throw AppError.notFound('Invitation membership not found for this workspace');
  }

  const tokens = await issueTokens(finalUser);

  return { user: finalUser, ...tokens, activeTenantId };
}

/**
 * Removes member from tenant.
 */
export async function removeMemberFromTenant(
  tenantId: string,
  operatorUserId: string,
  memberId: string,
): Promise<void> {
  const member = await tenantsRepo.findTenantMemberById(memberId);
  if (!member || member.tenantId !== tenantId) {
    throw AppError.notFound('Member not found in this tenant');
  }

  if (member.userId === operatorUserId) {
    throw AppError.badRequest(
      'You cannot remove yourself from the tenant. Transfer ownership first.',
    );
  }

  // Edge Case safeguard: Cannot remove member if they are the last remaining OWNER
  const existingRoles = await rbacRepo.getMemberRoles(member.id);
  const isOwner = existingRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');
  if (isOwner) {
    const ownerCount = await rbacRepo.countTenantOwners(tenantId);
    if (ownerCount <= 1) {
      throw AppError.badRequest(
        'Cannot remove the last remaining Owner of this organization. Promote another member to Owner first.',
      );
    }

    // Only an Owner can remove another Owner
    const operatorMember = await tenantsRepo.findTenantMember(tenantId, operatorUserId);
    if (operatorMember) {
      const operatorRoles = await rbacRepo.getMemberRoles(operatorMember.id);
      const operatorIsOwner = operatorRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');
      if (!operatorIsOwner) {
        throw AppError.forbidden('Only an Owner can remove another Owner');
      }
    }
  }

  await tenantsRepo.softDeleteTenantMember(tenantId, memberId);
  disconnectWorkspaceMember(tenantId, member.userId);
  await rbacService.invalidateRbacCache(tenantId, member.userId);
  await tenantsRepo.bumpTenantMemberTokenVersion(tenantId, member.id);

  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: 'MEMBER.REMOVED',
    entityType: 'TenantMember',
    entityId: memberId,
    metadata: { removedUserId: member.userId },
  });
}

/**
 * Updates member role.
 */
export async function updateMemberRole(
  tenantId: string,
  operatorUserId: string,
  memberId: string,
  newRoleName: string,
  options?: { validFrom?: string | null; validTo?: string | null },
): Promise<{
  message: string;
  role: string;
  validFrom: Date | null;
  validTo: Date | null;
}> {
  const member = await tenantsRepo.findTenantMemberById(memberId);
  if (!member || member.tenantId !== tenantId) {
    throw AppError.notFound('Member not found in this tenant');
  }

  const validFromDate = options?.validFrom ? new Date(options.validFrom) : null;
  const validToDate = options?.validTo ? new Date(options.validTo) : null;
  if (validToDate && validToDate.getTime() <= Date.now()) {
    throw AppError.badRequest('Role expiration (validTo) must be in the future');
  }
  if (validFromDate && validToDate && validToDate.getTime() <= validFromDate.getTime()) {
    throw AppError.badRequest('Role expiration (validTo) must be after validFrom');
  }

  const existingRoles = await rbacRepo.getMemberRoles(member.id);
  const wasOwner = existingRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');
  const availableRoles = await rbacRepo.findRolesByTenant(tenantId);
  const matchedRole =
    availableRoles.find(
      (role) => canonicalTenantRoleKey(role).toLowerCase() === newRoleName.toLowerCase(),
    ) ?? availableRoles.find((role) => role.name.toLowerCase() === newRoleName.toLowerCase());
  if (!matchedRole) throw AppError.badRequest(`Role "${newRoleName}" is not valid for this tenant`);
  const willBeOwner = canonicalTenantRoleKey(matchedRole) === 'OWNER';
  const willBePermanentActiveOwner =
    willBeOwner &&
    validToDate === null &&
    (validFromDate === null || validFromDate.getTime() <= Date.now());

  // Edge Case 1: Last Owner Invariant (Cannot demote or expire the only remaining permanent active Owner)
  if (wasOwner && !willBePermanentActiveOwner) {
    const ownerCount = await rbacRepo.countTenantOwners(tenantId);
    if (ownerCount <= 1) {
      throw AppError.badRequest(
        'Cannot demote the last remaining Owner of this organization, or replace their role with an expiring or future-dated grant. Promote another permanent Owner first.',
      );
    }
  }

  // Edge Case 2: Privilege Escalation Prevention (Only an Owner can grant or revoke OWNER role)
  const operatorMember = await tenantsRepo.findTenantMember(tenantId, operatorUserId);
  if (operatorMember) {
    const operatorRoles = await rbacRepo.getMemberRoles(operatorMember.id);
    const operatorIsOwner = operatorRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');

    if (!operatorIsOwner && (willBeOwner || wasOwner)) {
      throw AppError.forbidden('Only an Owner can grant or revoke the Owner role');
    }

    const wasAdmin = existingRoles.some((r) => canonicalTenantRoleKey(r) === 'ADMIN');
    const willBeAdmin = canonicalTenantRoleKey(matchedRole) === 'ADMIN';
    if (!operatorIsOwner && wasAdmin && !willBeAdmin) {
      throw AppError.forbidden('Only an Owner can demote an Admin');
    }

    if (!operatorIsOwner) {
      const [operatorEffective, targetRolePerms, ...existingRolePermsLists] = await Promise.all([
        rbacService.resolveUserPermissions(tenantId, operatorUserId),
        rbacRepo.getRolePermissionKeys(matchedRole.id),
        ...existingRoles.map((r) => rbacRepo.getRolePermissionKeys(r.id)),
      ]);
      const held = new Set(operatorEffective.permissions ?? []);
      if (!held.has('*')) {
        const missingTarget = targetRolePerms.filter((p) => !held.has(p));
        if (missingTarget.length > 0) {
          throw AppError.forbidden(
            'You cannot assign a role containing permissions you do not hold',
          );
        }
        const missingExisting = existingRolePermsLists.flat().filter((p) => !held.has(p));
        if (missingExisting.length > 0) {
          throw AppError.forbidden(
            'You cannot revoke a role containing permissions you do not hold',
          );
        }
      }
    }
  }

  await rbacRepo.withTransaction(tenantId, async (tx) => {
    for (const r of existingRoles) {
      await rbacRepo.removeRoleFromMember(member.id, r.id, tenantId, tx);
    }
    await rbacRepo.assignRoleToMember(member.id, matchedRole.id, tenantId, {
      validFrom: validFromDate,
      validTo: validToDate,
      grantedByMemberId: operatorMember?.id ?? null,
      executor: tx,
    });
  });
  await rbacService.invalidateRbacCache(tenantId, member.userId);

  disconnectWorkspaceMember(tenantId, member.userId);
  // Permissions are re-read per request; invalidate only this workspace's claims.
  await tenantsRepo.bumpTenantMemberTokenVersion(tenantId, member.id);

  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: 'MEMBER.ROLE_CHANGED',
    entityType: 'TenantMember',
    entityId: member.id,
    metadata: {
      previousRoles: existingRoles.map((r) => r.name),
      newRole: matchedRole.name,
      validFrom: validFromDate?.toISOString() ?? null,
      validTo: validToDate?.toISOString() ?? null,
      grantedByMemberId: operatorMember?.id ?? null,
    },
  });

  return {
    message: 'Member role updated successfully',
    role: matchedRole.name,
    validFrom: validFromDate,
    validTo: validToDate,
  };
}

/**
 * Updates tenant member status.
 */
export async function updateTenantMemberStatus(
  tenantId: string,
  operatorUserId: string,
  memberId: string,
  status: 'ACTIVE' | 'SUSPENDED',
): Promise<{ message: string; member: TenantMember }> {
  const member = await tenantsRepo.findTenantMemberById(memberId);
  if (!member || member.tenantId !== tenantId) {
    throw AppError.notFound('Member not found in this tenant');
  }

  if (member.userId === operatorUserId && status === 'SUSPENDED') {
    throw AppError.badRequest('You cannot suspend your own membership');
  }

  if (status === 'SUSPENDED') {
    const existingRoles = await rbacRepo.getMemberRoles(member.id);
    const isOwner = existingRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');
    if (isOwner) {
      const ownerCount = await rbacRepo.countTenantOwners(tenantId);
      if (ownerCount <= 1) {
        throw AppError.badRequest('Cannot suspend the last remaining Owner of this organization.');
      }
    }
  }

  const updated = await tenantsRepo.updateTenantMemberStatus(tenantId, memberId, status);
  if (!updated) {
    throw AppError.internal('Failed to update member status');
  }

  if (status === 'SUSPENDED') {
    disconnectWorkspaceMember(tenantId, member.userId);
    await rbacService.invalidateRbacCache(tenantId, member.userId);
    await tenantsRepo.bumpTenantMemberTokenVersion(tenantId, member.id);
  }

  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: status === 'SUSPENDED' ? 'MEMBER.SUSPENDED' : 'MEMBER.REACTIVATED',
    entityType: 'TenantMember',
    entityId: memberId,
    metadata: { targetUserId: member.userId, status },
  });

  return {
    message: `Member successfully ${status.toLowerCase()}`,
    member: updated,
  };
}

/**
 * Handles offboard tenant member.
 */
export async function offboardTenantMember(
  tenantId: string,
  operatorUserId: string,
  memberId: string,
  dto: OffboardMemberDto,
): Promise<{
  message: string;
  member: TenantMember;
  reassignedFilesCount: number;
}> {
  const member = await tenantsRepo.findTenantMemberById(memberId);
  if (!member || member.tenantId !== tenantId) {
    throw AppError.notFound('Member not found in this tenant');
  }

  if (member.userId === operatorUserId) {
    throw AppError.badRequest('You cannot offboard yourself from the tenant');
  }

  // Last Owner guard: Cannot offboard if member is the last remaining OWNER
  const existingRoles = await rbacRepo.getMemberRoles(member.id);
  const isOwner = existingRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');
  if (isOwner) {
    const ownerCount = await rbacRepo.countTenantOwners(tenantId);
    if (ownerCount <= 1) {
      throw AppError.badRequest(
        'Cannot offboard the last remaining Owner of this organization. Transfer ownership first.',
      );
    }
  }

  // Find operator member to track who offboarded
  const operatorMember = await tenantsRepo.findTenantMember(tenantId, operatorUserId);

  // Validate reassignment target if provided
  let reassignedFilesCount = 0;
  if (dto.reassignToMemberId) {
    if (dto.reassignToMemberId === memberId) {
      throw AppError.badRequest('Cannot reassign resources to the member being offboarded');
    }
    const targetMember = await tenantsRepo.findTenantMemberById(dto.reassignToMemberId);
    if (!targetMember || targetMember.tenantId !== tenantId) {
      throw AppError.badRequest('Reassignment target member not found in this tenant');
    }
    if (targetMember.status !== 'ACTIVE') {
      throw AppError.badRequest('Reassignment target member must be active');
    }

    reassignedFilesCount = await filesRepo.reassignOwnerFiles(
      tenantId,
      member.userId,
      targetMember.userId,
    );
  }

  // Update member status to SUSPENDED, reparent direct reports, and reassign entity assignments atomically
  const updated = await withTenantTransaction(tenantId, async (tx) => {
    if (dto.reassignToMemberId) {
      await assignmentsService.reassignAllEntities(
        tenantId,
        memberId,
        dto.reassignToMemberId,
        operatorMember?.id ?? null,
        tx,
      );
    }

    await hierarchyService.reparentDirectReportsOnOffboard(tenantId, memberId, tx);

    return tenantsRepo.updateTenantMemberMetadata(tenantId, memberId, {
      status: 'SUSPENDED',
      offboardedAt: new Date(),
      offboardedByMemberId: operatorMember?.id ?? null,
      reassignedToMemberId: dto.reassignToMemberId ?? null,
    });
  });

  if (!updated) {
    throw AppError.internal('Failed to update member offboarding status');
  }

  // Invalidate sessions and RBAC cache
  disconnectWorkspaceMember(tenantId, member.userId);
  await rbacService.invalidateRbacCache(tenantId, member.userId);
  await tenantsRepo.bumpTenantMemberTokenVersion(tenantId, member.id);

  // Audit event
  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: 'MEMBER.OFFBOARDED',
    entityType: 'TenantMember',
    entityId: memberId,
    metadata: {
      targetUserId: member.userId,
      reassignedToMemberId: dto.reassignToMemberId,
      reassignedFilesCount,
      reason: dto.reason,
    },
  });

  return {
    message: 'Member successfully offboarded',
    member: updated,
    reassignedFilesCount,
  };
}

/**
 * Handles bulk invite members.
 */
export async function bulkInviteMembers(
  tenantId: string,
  operatorUserId: string,
  invites: Array<BulkInviteItemDto | { email: string; role?: string }>,
): Promise<{
  successful: Array<{ email: string; role: string; inviteUrl?: string }>;
  failed: Array<{ email: string; reason: string }>;
}> {
  const overview = await billingService.getTenantBillingOverview(tenantId);
  const maxMembers = overview.limits.maxMembers;
  if (maxMembers !== null) {
    const currentMembers = overview.usage.members;
    const remainingSeats = Math.max(0, maxMembers - currentMembers);
    if (remainingSeats < invites.length) {
      throw AppError.forbidden(
        `Cannot invite ${invites.length} members. Only ${remainingSeats} seat(s) remaining on your current plan. Please upgrade your subscription.`,
      );
    }
  }

  const successful: Array<{ email: string; role: string; inviteUrl?: string }> = [];
  const failed: Array<{ email: string; reason: string }> = [];

  for (const inv of invites) {
    try {
      const result = await addMemberToTenant(tenantId, operatorUserId, inv as AddMemberDto);
      successful.push({
        email: inv.email,
        role: result.role,
        inviteUrl: result.inviteUrl,
      });
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Failed to send invite';
      failed.push({ email: inv.email, reason });
    }
  }

  return { successful, failed };
}

/**
 * Handles transfer tenant ownership.
 */
export async function transferTenantOwnership(
  tenantId: string,
  operatorUserId: string,
  newOwnerMemberId: string,
  newRoleForFormerOwner = 'ADMIN',
): Promise<{ message: string; newOwnerId: string; formerOwnerRole: string }> {
  // 1. Verify target member exists in this tenant
  const targetMember = await tenantsRepo.findTenantMemberById(newOwnerMemberId);
  if (!targetMember || targetMember.tenantId !== tenantId) {
    throw AppError.notFound('Target member not found in this tenant');
  }

  if (targetMember.status !== 'ACTIVE') {
    throw AppError.badRequest('Ownership can only be transferred to an ACTIVE member');
  }

  if (targetMember.userId === operatorUserId) {
    throw AppError.badRequest('You are already the owner of this workspace');
  }

  // 2. Verify operator is currently an OWNER
  const operatorMember = await tenantsRepo.findTenantMember(tenantId, operatorUserId);
  if (!operatorMember) {
    throw AppError.forbidden('You are not a member of this tenant');
  }

  const operatorRoles = await rbacRepo.getMemberRoles(operatorMember.id);
  const operatorIsOwner = operatorRoles.some((r) => canonicalTenantRoleKey(r) === 'OWNER');
  if (!operatorIsOwner) {
    throw AppError.forbidden('Only an existing Owner can transfer workspace ownership');
  }

  // 3. Resolve OWNER role and demotion role (e.g. ADMIN)
  const availableRoles = await rbacRepo.findRolesByTenant(tenantId);
  const ownerRole = availableRoles.find((r) => canonicalTenantRoleKey(r) === 'OWNER');
  const demotedRole = availableRoles.find(
    (r) => r.name.toLowerCase() === newRoleForFormerOwner.toLowerCase(),
  );

  if (!ownerRole) {
    throw AppError.internal('Owner role definition not found');
  }
  if (!demotedRole) {
    throw AppError.badRequest(`Role "${newRoleForFormerOwner}" is not valid for this tenant`);
  }

  // 4. Atomic role updates
  // Assign OWNER role to target member
  const targetRoles = await rbacRepo.getMemberRoles(targetMember.id);
  for (const r of targetRoles) {
    await rbacRepo.removeRoleFromMember(targetMember.id, r.id, tenantId);
  }
  await rbacRepo.assignRoleToMember(targetMember.id, ownerRole.id);

  // Demote former owner
  for (const r of operatorRoles) {
    await rbacRepo.removeRoleFromMember(operatorMember.id, r.id, tenantId);
  }
  await rbacRepo.assignRoleToMember(operatorMember.id, demotedRole.id);

  // Invalidate caches and tokens so sessions immediately re-evaluate permissions
  await rbacService.invalidateRbacCache(tenantId, targetMember.userId);
  await rbacService.invalidateRbacCache(tenantId, operatorUserId);
  disconnectWorkspaceMember(tenantId, targetMember.userId);
  await tenantsRepo.bumpTenantMemberTokenVersion(tenantId, targetMember.id);
  disconnectWorkspaceMember(tenantId, operatorUserId);
  await tenantsRepo.bumpTenantMemberTokenVersion(tenantId, operatorMember.id);

  await logSecurityEvent({
    tenantId,
    userId: operatorUserId,
    action: 'TENANT.OWNERSHIP_TRANSFERRED',
    entityType: 'Tenant',
    entityId: tenantId,
    metadata: {
      formerOwnerId: operatorUserId,
      newOwnerId: targetMember.userId,
      newOwnerMemberId,
      newRoleForFormerOwner: demotedRole.name,
    },
  });

  return {
    message: 'Workspace ownership successfully transferred',
    newOwnerId: targetMember.userId,
    formerOwnerRole: demotedRole.name,
  };
}

// -----------------------------------------------------------------------------
// Org Chart & Bulk Member Import
// -----------------------------------------------------------------------------

export interface OrgChartNode {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  department: string | null;
  jobTitle: string | null;
  managerMemberId: string | null;
  status: string;
  directReportsCount: number;
  directReports: OrgChartNode[];
}

/**
 * Retrieves tenant org chart.
 */
export async function getTenantOrgChart(tenantId: string): Promise<{
  roots: OrgChartNode[];
  totalMembers: number;
  departments: string[];
}> {
  const paginated = await tenantsRepo.findTenantMembersPaginated(tenantId, {
    limit: 1000,
    page: 1,
    status: 'ACTIVE',
    sortBy: 'joinedAt',
    sortOrder: 'asc',
  });

  const activeMembers = paginated.items;
  const memberMap = new Map<string, OrgChartNode>();
  const departmentsSet = new Set<string>();

  for (const m of activeMembers) {
    if (m.department) departmentsSet.add(m.department);
    memberMap.set(m.id, {
      id: m.id,
      userId: m.userId,
      name: m.name || m.email,
      email: m.email,
      avatarUrl: m.avatarUrl ?? null,
      role: m.role || 'MEMBER',
      department: m.department ?? null,
      jobTitle: m.jobTitle ?? null,
      managerMemberId:
        (m as unknown as { managerMemberId?: string | null })?.managerMemberId ?? null,
      status: m.status,
      directReportsCount: 0,
      directReports: [],
    });
  }

  const roots: OrgChartNode[] = [];
  for (const node of memberMap.values()) {
    if (node.managerMemberId && memberMap.has(node.managerMemberId)) {
      const parent = memberMap.get(node.managerMemberId)!;
      parent.directReports.push(node);
      parent.directReportsCount += 1;
    } else {
      roots.push(node);
    }
  }

  return {
    roots,
    totalMembers: activeMembers.length,
    departments: Array.from(departmentsSet).sort(),
  };
}

const emailSchema = z.string().email();

function validateImportRowFields(r: {
  email: string;
  firstName?: string;
  lastName?: string;
  jobTitle?: string;
  department?: string;
  phone?: string;
  managerEmail?: string | null;
}): string | undefined {
  if (!emailSchema.safeParse(r.email.trim()).success) {
    return 'Invalid email address';
  }
  if (r.managerEmail && !emailSchema.safeParse(r.managerEmail.trim()).success) {
    return 'Invalid manager email address';
  }
  if (r.firstName && r.firstName.length > 50) {
    return 'First name must be at most 50 characters';
  }
  if (r.lastName && r.lastName.length > 50) {
    return 'Last name must be at most 50 characters';
  }
  if (r.phone && r.phone.length > 30) {
    return 'Phone must be at most 30 characters';
  }
  if (r.jobTitle && r.jobTitle.length > 100) {
    return 'Job title must be at most 100 characters';
  }
  if (r.department && r.department.length > 100) {
    return 'Department must be at most 100 characters';
  }
  return undefined;
}

/**
 * Validates member import.
 */
export async function validateMemberImport(
  tenantId: string,
  rows: Array<{
    email: string;
    role?: string;
    firstName?: string;
    lastName?: string;
    jobTitle?: string;
    department?: string;
    phone?: string;
    managerEmail?: string | null;
  }>,
) {
  const overview = await billingService.getTenantBillingOverview(tenantId);
  const maxMembers = overview.limits.maxMembers;
  const currentMembers = overview.usage.members;
  const quotaAvailable = maxMembers !== null ? Math.max(0, maxMembers - currentMembers) : 999999;

  const paginated = await tenantsRepo.findTenantMembersPaginated(tenantId, {
    limit: 2000,
    page: 1,
    sortBy: 'joinedAt',
    sortOrder: 'asc',
  });
  const existingEmailSet = new Set(
    paginated.items.map((m) => m.email?.toLowerCase()).filter(Boolean),
  );

  const allowedRoles = new Set(
    (await rbacRepo.findRolesByTenant(tenantId))
      .filter(
        (role) => role.isActive && canonicalTenantRoleKey(role) !== rbacService.SYSTEM_ROLES.OWNER,
      )
      .map((role) => role.name.toLowerCase()),
  );
  const seenEmails = new Set<string>();
  const validationResults = rows.map((r, idx) => {
    const emailNorm = r.email.toLowerCase().trim();
    const managerEmailNorm = r.managerEmail?.trim() || undefined;
    let status: 'VALID' | 'ERROR' | 'DUPLICATE' = 'VALID';
    let error: string | undefined;

    const fieldError = validateImportRowFields({
      ...r,
      managerEmail: managerEmailNorm,
    });
    if (fieldError) {
      status = 'ERROR';
      error = fieldError;
    } else if (!allowedRoles.has((r.role || 'MEMBER').toLowerCase())) {
      status = 'ERROR';
      error = 'Select an assignable workspace role';
    } else if (existingEmailSet.has(emailNorm)) {
      status = 'DUPLICATE';
      error = 'Already an existing member in this workspace';
    } else if (seenEmails.has(emailNorm)) {
      status = 'DUPLICATE';
      error = 'Duplicate email within the import file';
    } else {
      seenEmails.add(emailNorm);
    }

    return {
      row: idx + 1,
      email: r.email,
      role: r.role || 'MEMBER',
      firstName: r.firstName,
      lastName: r.lastName,
      jobTitle: r.jobTitle,
      department: r.department,
      phone: r.phone,
      managerEmail: managerEmailNorm,
      status,
      error,
    };
  });

  const validCount = validationResults.filter((r) => r.status === 'VALID').length;
  const errorCount = validationResults.length - validCount;
  const hasQuota = validCount <= quotaAvailable;

  return {
    valid: errorCount === 0 && hasQuota,
    quotaAvailable,
    totalRows: rows.length,
    validCount,
    errorCount,
    exceedsQuota: !hasQuota,
    rows: validationResults,
  };
}

/**
 * Executes member import.
 */
export async function executeMemberImport(
  tenantId: string,
  operatorUserId: string,
  rows: Array<{
    email: string;
    role?: string;
    firstName?: string;
    lastName?: string;
    jobTitle?: string;
    department?: string;
    phone?: string;
    managerEmail?: string | null;
  }>,
  sendInviteEmails = true,
  onProgress?: (processed: number, total: number) => Promise<void>,
) {
  const validation = await validateMemberImport(tenantId, rows);
  if (validation.exceedsQuota) {
    throw AppError.forbidden(
      `Import exceeds seat quota. Only ${validation.quotaAvailable} seat(s) available.`,
    );
  }

  const validRows = validation.rows.filter((r) => r.status === 'VALID');
  const results: Array<{ email: string; status: 'IMPORTED' | 'FAILED'; error?: string }> = [];
  const importedMemberIdByEmail = new Map<string, string>();
  const pendingManagerAssignments: Array<{ memberId: string; managerEmail: string }> = [];

  for (const r of validRows) {
    try {
      const added = await addMemberToTenant(
        tenantId,
        operatorUserId,
        {
          email: r.email,
          role: r.role,
          expiresInHours: 48,
          firstName: r.firstName,
          lastName: r.lastName,
          jobTitle: r.jobTitle,
          department: r.department,
          phone: r.phone,
        },
        undefined,
        sendInviteEmails,
      );
      importedMemberIdByEmail.set(r.email.toLowerCase().trim(), added.member.id);
      if (r.managerEmail?.trim()) {
        pendingManagerAssignments.push({
          memberId: added.member.id,
          managerEmail: r.managerEmail.toLowerCase().trim(),
        });
      }
      results.push({ email: r.email, status: 'IMPORTED' });
    } catch (err: unknown) {
      const msg = err instanceof AppError ? err.message : 'Import failed';
      results.push({ email: r.email, status: 'FAILED', error: msg });
    }
    await onProgress?.(results.length, validRows.length);
  }

  for (const { memberId, managerEmail } of pendingManagerAssignments) {
    try {
      let managerMemberId = importedMemberIdByEmail.get(managerEmail);
      if (!managerMemberId) {
        const managerUser = await authRepo.findByEmail(managerEmail);
        if (managerUser) {
          const managerMember = await tenantsRepo.findTenantMember(tenantId, managerUser.id);
          if (managerMember) {
            managerMemberId = managerMember.id;
          }
        }
      }
      if (managerMemberId && managerMemberId !== memberId) {
        await hierarchyService.setManager(tenantId, memberId, managerMemberId);
      }
    } catch (err) {
      logger.warn({ err, tenantId, memberId, managerEmail }, 'Failed to assign imported manager');
    }
  }

  const importedCount = results.filter((r) => r.status === 'IMPORTED').length;

  await auditRepo.createAuditLog({
    tenantId,
    action: 'MEMBERS.BULK_IMPORTED',
    entityType: 'TenantMember',
    actorType: 'USER',
    actorUserId: operatorUserId,
    metadata: {
      totalSubmitted: rows.length,
      importedCount,
      failedCount: results.length - importedCount,
    },
  });

  return {
    totalSubmitted: rows.length,
    importedCount,
    failedCount: results.length - importedCount,
    results,
  };
}
