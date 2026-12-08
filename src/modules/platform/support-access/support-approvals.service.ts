import { and, desc, eq, gt, gte, isNotNull, isNull, or } from 'drizzle-orm';
import { z } from 'zod';

import { db, type DbExecutor } from '@/config/db';
import { platformAuditLogs, staffNotifications, supportAccessApprovals } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { AppError } from '@/lib/errors';
import { resolveUserPermissions } from '@/modules/access/rbac/rbac.service';
import * as authRepo from '@/modules/identity/auth/auth.repository';
import { startSupportSessionDto } from '@/modules/platform/platform.dto';
import { PLATFORM_PERMISSIONS, PLATFORM_ROLES } from '@/modules/platform/platform.permissions';
import * as platformRepo from '@/modules/platform/platform.repository';
import { requiresSupportWriteAccess } from '@/modules/platform/support-access/support-scope';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';
import { emitToStaff } from '@/sockets/emitter';

export const requestSupportApprovalDto = startSupportSessionDto
  .omit({ approvalId: true })
  .extend({ kind: z.enum(['STAFF', 'TENANT_CONSENT']) })
  .strict();
export const approvalIdParamsDto = z.object({ approvalId: z.string().uuid() });

async function requireStaffPermission(staffId: string, permission: string | string[]) {
  const staff = await platformRepo.findStaffById(staffId);
  if (!staff || staff.status !== 'ACTIVE') throw AppError.unauthorized();
  const held = await platformRepo.getEffectiveStaffPermissionKeys(staff.id, staff.roleId);
  if (
    staff.roleKey !== PLATFORM_ROLES.SUPER_ADMIN &&
    !(Array.isArray(permission)
      ? permission.some((key) => held.includes(key))
      : held.includes(permission))
  )
    throw AppError.forbidden('Support approval permission required');
  return staff;
}

async function resolveSupportTargetMember(
  tenant: NonNullable<Awaited<ReturnType<typeof tenantsRepo.findTenantById>>>,
  data: z.infer<typeof requestSupportApprovalDto>,
  mode: 'TENANT_SCOPED' | 'AS_MEMBER',
): Promise<string | null> {
  const tenantId = tenant.id;
  if (mode !== 'AS_MEMBER') return null;
  return withTenantTransaction(
    tenantId,
    async () => {
      const member = data.targetMemberId
        ? await tenantsRepo.findTenantMemberById(data.targetMemberId)
        : data.targetUserId
          ? await tenantsRepo.findTenantMember(tenantId, data.targetUserId)
          : null;
      if (!member || member.tenantId !== tenantId || member.status !== 'ACTIVE')
        throw AppError.badRequest('Active target member required');
      return member.id;
    },
    await getTenantDb({
      id: tenant.id,
      databaseMode: tenant.databaseMode,
      databaseKey: tenant.databaseKey,
      databaseSecretRef: tenant.databaseSecretRef,
    }),
  );
}

/**
 * Requests support approval.
 */
export async function requestSupportApproval(
  staffId: string,
  tenantId: string,
  input: z.infer<typeof requestSupportApprovalDto>,
  requestId?: string,
) {
  await requireStaffPermission(staffId, PLATFORM_PERMISSIONS.SUPPORT_START);
  const data = requestSupportApprovalDto.parse(input);
  if (requiresSupportWriteAccess(data.scope))
    await requireStaffPermission(staffId, PLATFORM_PERMISSIONS.SUPPORT_WRITE);
  if (data.mode === 'AS_MEMBER' || data.targetMemberId || data.targetUserId)
    await requireStaffPermission(staffId, PLATFORM_PERMISSIONS.SUPPORT_IMPERSONATE);
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (
    !tenant ||
    tenant.deletedAt ||
    tenant.allowSupportAccess === false ||
    !['ACTIVE', 'TRIALING'].includes(tenant.status)
  )
    throw AppError.notFound('Workspace unavailable for support');
  const mode = data.targetMemberId || data.targetUserId ? 'AS_MEMBER' : data.mode;
  const targetMemberId = await resolveSupportTargetMember(tenant, data, mode);
  return db.transaction(async (tx) => {
    const [approval] = await tx
      .insert(supportAccessApprovals)
      .values({
        tenantId,
        requestedByStaffId: staffId,
        kind: data.kind,
        scope: data.scope,
        mode,
        targetMemberId,
        durationMinutes: data.durationMinutes,
        reason: data.reason,
        requestId,
        expiresAt: new Date(Date.now() + 15 * 60_000),
      })
      .returning();
    if (!approval) throw AppError.internal('Unable to create support approval request');
    await tx.insert(platformAuditLogs).values({
      actorStaffId: staffId,
      action: 'tenant_support.approval_requested',
      targetType: 'support_approval',
      targetId: approval.id,
      tenantId,
      requestId,
      metadata: { kind: data.kind, scope: data.scope, mode, reason: data.reason },
    });
    return approval;
  });
}

/**
 * Lists staff support approvals.
 */
export async function listStaffSupportApprovals(staffId: string) {
  const staff = await requireStaffPermission(staffId, [
    PLATFORM_PERMISSIONS.SUPPORT_START,
    PLATFORM_PERMISSIONS.SUPPORT_APPROVE,
  ]);
  const held = await platformRepo.getEffectiveStaffPermissionKeys(staff.id, staff.roleId);
  const canApprove =
    staff.roleKey === PLATFORM_ROLES.SUPER_ADMIN ||
    held.includes(PLATFORM_PERMISSIONS.SUPPORT_APPROVE);
  return db
    .select()
    .from(supportAccessApprovals)
    .where(
      and(
        gt(supportAccessApprovals.expiresAt, new Date()),
        isNull(supportAccessApprovals.consumedAt),
        canApprove
          ? or(
              eq(supportAccessApprovals.requestedByStaffId, staffId),
              eq(supportAccessApprovals.kind, 'STAFF'),
            )
          : eq(supportAccessApprovals.requestedByStaffId, staffId),
      ),
    )
    .orderBy(desc(supportAccessApprovals.createdAt))
    .limit(100);
}

async function requireOwner(tenantId: string, userId: string) {
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant || tenant.deletedAt || !['ACTIVE', 'TRIALING'].includes(tenant.status))
    throw AppError.notFound('Workspace not found');
  return withTenantTransaction(
    tenantId,
    async () => {
      const member = await tenantsRepo.findTenantMember(tenantId, userId);
      if (
        !member ||
        member.status !== 'ACTIVE' ||
        !(await resolveUserPermissions(tenantId, userId)).roles.includes('OWNER')
      )
        throw AppError.forbidden('Only a workspace owner can consent to support access');
      return member.id;
    },
    await getTenantDb({
      id: tenant.id,
      databaseMode: tenant.databaseMode,
      databaseKey: tenant.databaseKey,
      databaseSecretRef: tenant.databaseSecretRef,
    }),
  );
}

/**
 * Lists tenant support approvals.
 */
export async function listTenantSupportApprovals(tenantId: string, userId: string) {
  await requireOwner(tenantId, userId);
  return db
    .select()
    .from(supportAccessApprovals)
    .where(
      and(
        eq(supportAccessApprovals.tenantId, tenantId),
        eq(supportAccessApprovals.kind, 'TENANT_CONSENT'),
        gt(supportAccessApprovals.expiresAt, new Date()),
        isNull(supportAccessApprovals.consumedAt),
      ),
    )
    .orderBy(desc(supportAccessApprovals.createdAt))
    .limit(100);
}

type ApprovalActor = { staffId: string } | { tenantId: string; userId: string };

async function resolveApprovalActor(
  request: typeof supportAccessApprovals.$inferSelect,
  actor: ApprovalActor,
) {
  let approvedByStaffId: string | undefined;
  let approvedByMemberId: string | undefined;
  if ('staffId' in actor) {
    await requireStaffPermission(actor.staffId, PLATFORM_PERMISSIONS.SUPPORT_APPROVE);
    if (request.kind !== 'STAFF' || request.requestedByStaffId === actor.staffId)
      throw AppError.forbidden('A different authorized staff member must approve this request');
    approvedByStaffId = actor.staffId;
  } else {
    if (request.kind !== 'TENANT_CONSENT' || request.tenantId !== actor.tenantId)
      throw AppError.notFound('Support approval not found');
    const requester = await platformRepo.findStaffById(request.requestedByStaffId);
    const approver = await authRepo.findById(actor.userId);
    if (
      requester?.userId === actor.userId ||
      (requester?.email && requester.email.toLowerCase() === approver?.email?.toLowerCase())
    )
      throw AppError.forbidden('A different person must consent to support access');
    approvedByMemberId = await requireOwner(actor.tenantId, actor.userId);
  }
  return { approvedByStaffId, approvedByMemberId };
}

/**
 * Approves support access.
 */
export async function approveSupportAccess(
  approvalId: string,
  actor: ApprovalActor,
  requestId?: string,
) {
  const [request] = await db
    .select()
    .from(supportAccessApprovals)
    .where(eq(supportAccessApprovals.id, approvalId));
  if (!request) throw AppError.notFound('Support approval not found');
  const { approvedByStaffId, approvedByMemberId } = await resolveApprovalActor(request, actor);
  const result = await db.transaction(async (tx) => {
    const [approved] = await tx
      .update(supportAccessApprovals)
      .set({ approvedByStaffId, approvedByMemberId, approvedAt: new Date() })
      .where(
        and(
          eq(supportAccessApprovals.id, approvalId),
          isNull(supportAccessApprovals.approvedAt),
          isNull(supportAccessApprovals.consumedAt),
          gt(supportAccessApprovals.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!approved)
      throw AppError.conflict('This approval has expired or has already been approved or consumed');
    await tx.insert(platformAuditLogs).values({
      actorStaffId: approvedByStaffId ?? null,
      action: 'tenant_support.approved',
      targetType: 'support_approval',
      targetId: approvalId,
      tenantId: request.tenantId,
      requestId,
      metadata: {
        approvedByMemberId,
        kind: request.kind,
        requestedByStaffId: request.requestedByStaffId,
      },
    });
    await tx.insert(staffNotifications).values({
      recipientStaffId: request.requestedByStaffId,
      type: 'support.approved',
      title: 'Support access approved',
      body: 'Your support access request was approved. Open support sessions to continue before the approval expires.',
      link: '/platform/support-sessions',
    });
    return approved;
  });
  emitToStaff(request.requestedByStaffId, 'notification:new', { type: 'support.approved' });
  return result;
}

/**
 * Handles consume support approval.
 */
export async function consumeSupportApproval(
  tx: DbExecutor,
  approvalId: string | undefined,
  context: {
    staffId: string;
    tenantId: string;
    mode: 'TENANT_SCOPED' | 'AS_MEMBER';
    scope: 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN';
    targetMemberId?: string;
    durationMinutes: number;
  },
) {
  if (!approvalId)
    throw AppError.forbidden('Verified support approval is required for write access');
  const [approval] = await tx
    .update(supportAccessApprovals)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(supportAccessApprovals.id, approvalId),
        eq(supportAccessApprovals.requestedByStaffId, context.staffId),
        eq(supportAccessApprovals.tenantId, context.tenantId),
        eq(supportAccessApprovals.mode, context.mode),
        eq(supportAccessApprovals.scope, context.scope),
        gte(supportAccessApprovals.durationMinutes, context.durationMinutes),
        context.targetMemberId
          ? eq(supportAccessApprovals.targetMemberId, context.targetMemberId)
          : isNull(supportAccessApprovals.targetMemberId),
        isNotNull(supportAccessApprovals.approvedAt),
        isNull(supportAccessApprovals.consumedAt),
        gt(supportAccessApprovals.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!approval || approval.durationMinutes < context.durationMinutes)
    throw AppError.forbidden(
      'Support approval is invalid, expired, consumed or does not match this access request',
    );
  return approval;
}
