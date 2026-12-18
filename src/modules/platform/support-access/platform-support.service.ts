import { db } from '@/config/db';
import { platformAuditLogs } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { AppError } from '@/lib/errors';
import * as rbacService from '@/modules/access/rbac/rbac.service';
import * as authRepo from '@/modules/identity/auth/auth.repository';
import { issueSupportToken } from '@/modules/identity/sessions/tokens';
import {
  resolveActorContext,
  type StaffActorContext,
} from '@/modules/platform/identity/platform-staff.service';
import {
  type ListSupportSessionsQueryDto,
  type QueryPlatformAuditLogsDto,
  type StartSupportSessionDto,
} from '@/modules/platform/platform.dto';
import { PLATFORM_PERMISSIONS, PLATFORM_ROLES } from '@/modules/platform/platform.permissions';
import * as platformRepo from '@/modules/platform/platform.repository';
import { consumeSupportApproval } from '@/modules/platform/support-access/support-approvals.service';
import { requiresSupportWriteAccess } from '@/modules/platform/support-access/support-scope';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';
import { disconnectSupportSession } from '@/sockets/emitter';

/**
 * Starts support session.
 */
export async function startSupportSession(
  actor: string | StaffActorContext,
  tenantId: string,
  data: StartSupportSessionDto,
  requestId?: string,
) {
  if (
    typeof actor === 'object' &&
    actor !== null &&
    (actor as StaffActorContext).isSupportSession
  ) {
    throw AppError.forbidden('Nested impersonation is strictly prohibited');
  }

  const actorCtx = await resolveActorContext(actor);
  if (actorCtx.isSupportSession) {
    throw AppError.forbidden('Nested impersonation is strictly prohibited');
  }

  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant || tenant.deletedAt || !['ACTIVE', 'TRIALING'].includes(tenant.status)) {
    throw AppError.notFound('Tenant organization not found');
  }

  if (tenant.allowSupportAccess === false) {
    throw AppError.forbidden('This workspace has disabled support access');
  }

  // Auto-promote to AS_MEMBER mode if target user or member is specified
  if ((data.targetUserId || data.targetMemberId) && data.mode === 'TENANT_SCOPED') {
    data.mode = 'AS_MEMBER';
  }

  // 1. Permission checks for scope & mode
  if (
    requiresSupportWriteAccess(data.scope) &&
    !actorCtx.permissions.includes(PLATFORM_PERMISSIONS.SUPPORT_WRITE) &&
    actorCtx.roleKey !== PLATFORM_ROLES.SUPER_ADMIN
  ) {
    throw AppError.forbidden(
      'Requires tenant_support:write permission for write-enabled support sessions',
    );
  }

  if (
    data.mode === 'AS_MEMBER' &&
    !actorCtx.permissions.includes(PLATFORM_PERMISSIONS.SUPPORT_IMPERSONATE) &&
    actorCtx.roleKey !== PLATFORM_ROLES.SUPER_ADMIN
  ) {
    throw AppError.forbidden(
      'Requires tenant_support:impersonate permission for AS_MEMBER mode support sessions',
    );
  }

  let targetUserId = data.targetUserId;
  let targetMemberId = data.targetMemberId;

  // 2. Validate target member if AS_MEMBER mode
  if (data.mode === 'AS_MEMBER') {
    const requestedMemberId = targetMemberId;
    const requestedUserId = targetUserId;
    let member = null;
    if (requestedMemberId) {
      member = await withTenantTransaction(
        tenantId,
        () => tenantsRepo.findTenantMemberById(requestedMemberId),
        await getTenantDb({
          id: tenant.id,
          databaseMode: tenant.databaseMode,
          databaseKey: tenant.databaseKey,
          databaseSecretRef: tenant.databaseSecretRef,
        }),
      );
    } else if (requestedUserId) {
      member = await withTenantTransaction(
        tenantId,
        () => tenantsRepo.findTenantMember(tenantId, requestedUserId),
        await getTenantDb({
          id: tenant.id,
          databaseMode: tenant.databaseMode,
          databaseKey: tenant.databaseKey,
          databaseSecretRef: tenant.databaseSecretRef,
        }),
      );
    }

    if (!member || member.status !== 'ACTIVE' || member.tenantId !== tenantId) {
      throw AppError.badRequest('Target member not found or is not active in this workspace');
    }

    const targetUser = await authRepo.findById(member.userId);
    if (!targetUser || targetUser.status !== 'ACTIVE') {
      throw AppError.badRequest('Target member not found or is not active in this workspace');
    }

    targetMemberId = member.id;
    targetUserId = member.userId;

    // Target is not OWNER unless caller is SUPER_ADMIN
    const resolvedTarget = await withTenantTransaction(
      tenantId,
      () => rbacService.resolveUserPermissions(tenantId, member.userId),
      await getTenantDb({
        id: tenant.id,
        databaseMode: tenant.databaseMode,
        databaseKey: tenant.databaseKey,
        databaseSecretRef: tenant.databaseSecretRef,
      }),
    );
    const isOwner = resolvedTarget.roles.some(
      (r) => r.toUpperCase() === rbacService.SYSTEM_ROLES.OWNER,
    );
    if (isOwner && actorCtx.roleKey !== PLATFORM_ROLES.SUPER_ADMIN) {
      throw AppError.forbidden(
        'Only Super Admin may initiate a support session targeting a workspace Owner',
      );
    }
  }

  const durationMinutes = Math.min(120, Math.max(5, data.durationMinutes ?? 30));
  const expiresAt = new Date(Date.now() + durationMinutes * 60 * 1000);

  const session = await db.transaction(async (tx) => {
    if (requiresSupportWriteAccess(data.scope)) {
      await consumeSupportApproval(tx, data.approvalId, {
        staffId: actorCtx.id,
        tenantId,
        mode: data.mode,
        scope: data.scope,
        targetMemberId,
        durationMinutes,
      });
    }
    const session = await platformRepo.createSupportSession(
      {
        staffId: actorCtx.id,
        tenantId,
        mode: data.mode,
        scope: data.scope,
        targetUserId: targetUserId ?? null,
        targetMemberId: targetMemberId ?? null,
        reason: data.reason,
        ticketRef: data.ticketRef,
        status: 'ACTIVE',
        expiresAt,
      },
      tx,
    );
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actorCtx.id,
      action: 'tenant_support.started',
      targetType: 'tenant',
      targetId: tenantId,
      tenantId,
      requestId,
      metadata: {
        sessionId: session.id,
        mode: data.mode,
        scope: data.scope,
        reason: data.reason,
        durationMinutes,
        targetMemberId,
        approvalId: data.approvalId,
      },
    });
    return session;
  });

  const { token, expiresInSeconds } = issueSupportToken(
    {
      sess: session.id,
      staffId: session.staffId,
      tenantId: session.tenantId,
      mode: session.mode as 'TENANT_SCOPED' | 'AS_MEMBER',
      scope: session.scope as 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN',
      targetUserId: session.targetUserId,
    },
    durationMinutes,
  );

  return {
    sessionId: session.id,
    tenantId,
    tenantSlug: tenant.slug,
    mode: session.mode,
    scope: session.scope,
    targetUserId: session.targetUserId ?? null,
    targetMemberId: session.targetMemberId ?? null,
    ticketRef: session.ticketRef,
    reason: session.reason,
    expiresAt,
    status: session.status,
    token,
    accessToken: token,
    expiresInSeconds,
  };
}

/**
 * Handles enter support session.
 */
export async function enterSupportSession(
  actorStaffId: string,
  sessionId: string,
  requestId?: string,
  isNested?: boolean,
) {
  if (isNested) {
    throw AppError.forbidden('Nested impersonation is strictly prohibited');
  }

  const session = await platformRepo.findSupportSessionById(sessionId);
  if (!session) throw AppError.notFound('Support session not found');

  if (session.staffId !== actorStaffId) {
    throw AppError.forbidden('Only the initiating staff member may enter this support session');
  }

  if (session.status !== 'ACTIVE') {
    throw AppError.forbidden(`Support session is currently ${session.status.toLowerCase()}`);
  }

  const remainingSeconds = Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000);
  if (remainingSeconds <= 0) {
    await platformRepo.terminateSupportSession(sessionId, { status: 'EXPIRED' });
    throw AppError.badRequest('Support session has expired');
  }

  const durationMinutes = Math.min(120, Math.ceil(remainingSeconds / 60));
  const { token, expiresInSeconds } = issueSupportToken(
    {
      sess: session.id,
      staffId: session.staffId,
      tenantId: session.tenantId,
      mode: session.mode as 'TENANT_SCOPED' | 'AS_MEMBER',
      scope: session.scope as 'READ_ONLY' | 'FULL',
      targetUserId: session.targetUserId,
    },
    durationMinutes,
  );

  const tenant = await tenantsRepo.findTenantById(session.tenantId);

  await db.insert(platformAuditLogs).values({
    actorStaffId,
    action: 'tenant_support.entered',
    targetType: 'tenant',
    targetId: session.tenantId,
    tenantId: session.tenantId,
    metadata: { sessionId, mode: session.mode, scope: session.scope },
    requestId,
  });

  return {
    token,
    accessToken: token,
    expiresInSeconds,
    sessionId: session.id,
    tenantId: session.tenantId,
    tenantSlug: tenant?.slug,
    mode: session.mode,
    scope: session.scope,
    expiresAt: session.expiresAt,
  };
}

/**
 * Lists tenant members.
 */
export async function listTenantMembers(tenantId: string) {
  return platformRepo.findTenantMembers(tenantId);
}

/**
 * Lists active tenant member options for platform dropdowns.
 */
export async function listTenantMemberOptions(tenantId: string, search?: string) {
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant || tenant.deletedAt) throw AppError.notFound('Tenant organization not found');
  if (tenant.databaseMode === 'dedicated') {
    const dedicatedDb = await getTenantDb({
      id: tenant.id,
      databaseMode: tenant.databaseMode,
      databaseKey: tenant.databaseKey,
      databaseSecretRef: tenant.databaseSecretRef,
    });
    return withTenantTransaction(
      tenant.id,
      () => platformRepo.findActiveTenantMemberOptions(tenant.id, dedicatedDb, search),
      dedicatedDb,
    );
  }
  return platformRepo.findActiveTenantMemberOptions(tenant.id, db, search);
}

/**
 * Handles end support session.
 */
export async function endSupportSession(
  actor: string | StaffActorContext,
  sessionId: string,
  outcome?: string,
  requestId?: string,
) {
  const actorCtx = await resolveActorContext(actor);
  const session = await platformRepo.findSupportSessionById(sessionId);
  if (!session) throw AppError.notFound('Support session not found');

  const isSuperAdmin = actorCtx.roleKey === PLATFORM_ROLES.SUPER_ADMIN;
  const hasEndAny = actorCtx.permissions.includes(PLATFORM_PERMISSIONS.SUPPORT_END_ANY);
  if (session.staffId !== actorCtx.id && !isSuperAdmin && !hasEndAny) {
    throw AppError.forbidden(
      'Only the initiating staff member or Super Admin may terminate this session',
    );
  }

  const terminated = await platformRepo.terminateSupportSession(sessionId, {
    endedByStaffId: actorCtx.id,
    endOutcome: outcome,
    status: 'TERMINATED',
  });

  await db.insert(platformAuditLogs).values({
    actorStaffId: actorCtx.id,
    action: 'tenant_support.ended',
    targetType: 'tenant',
    targetId: session.tenantId,
    tenantId: session.tenantId,
    metadata: { sessionId, outcome },
    requestId,
  });

  disconnectSupportSession(sessionId);
  return terminated;
}

/**
 * Lists support sessions.
 */
export async function listSupportSessions(filters?: ListSupportSessionsQueryDto) {
  return platformRepo.listSupportSessionsPaginated(filters);
}

// ==========================================
// 4. Audit Trail Queries
// ==========================================

/**
 * Handles query audit logs.
 */
export async function queryAuditLogs(
  filters: QueryPlatformAuditLogsDto,
  actor?: { staffId: string; roleKey?: string },
) {
  return platformRepo.queryPlatformAuditLogs(filters, actor);
}

/**
 * Exports filtered platform audit logs as CSV.
 */
export async function exportAuditLogsCsv(
  filters: Partial<QueryPlatformAuditLogsDto>,
  actor?: { staffId: string; roleKey?: string },
) {
  return platformRepo.exportPlatformAuditLogsCsv(filters, actor);
}

/**
 * Verifies the cryptographic hash chain over platform audit logs.
 */
export async function verifyPlatformAuditChain(fromDate?: Date, toDate?: Date) {
  return platformRepo.verifyPlatformAuditChain(fromDate, toDate);
}

// ==========================================
// 5. Schema Seeder for Canonical Platform Permissions & System Roles
// ==========================================
