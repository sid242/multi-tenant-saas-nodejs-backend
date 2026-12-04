import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  roles,
  tenantInvitations,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
  type NewTenantInvitation,
  type TenantInvitation,
  type User,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { assertTenantScope, primaryDbHandle, tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { attachUsers } from '@/lib/attach-users';
import { AppError } from '@/lib/errors';
import { enforceProposedResource, resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import { invitationActionColumns } from './invitations.policy';

export interface InvitationWithDetails extends TenantInvitation {
  roleName?: string;
  tenantName?: string;
  tenantSlug?: string;
  invitedByName?: string | null;
  canRevoke?: boolean;
  canResend?: boolean;
}

/**
 * Finds invitation by token hash.
 * @param tokenHash - Input parameter.
 * @param executor - Input parameter.
 */
export async function findInvitationByTokenHash(
  tokenHash: string,
  executor: DbExecutor = tenantDb(),
): Promise<InvitationWithDetails | null> {
  const [invitation] = await executor
    .select()
    .from(tenantInvitations)
    .where(eq(tenantInvitations.tokenHash, tokenHash))
    .limit(1);

  if (!invitation) return null;

  // Resolve role from tenantDb
  const [role] = await executor
    .select({ name: roles.name })
    .from(roles)
    .where(eq(roles.id, invitation.roleId))
    .limit(1);

  // Resolve tenant and invitedBy from primaryDb
  const primaryDb = primaryDbHandle();
  const [tenant] = await primaryDb
    .select({ name: tenants.name, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, invitation.tenantId))
    .limit(1);

  let invitedByName: string | null = null;
  if (invitation.invitedByUserId) {
    const [inviter] = await primaryDb
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, invitation.invitedByUserId))
      .limit(1);
    invitedByName = inviter
      ? [inviter.firstName, inviter.lastName].filter(Boolean).join(' ')
      : null;
  }

  return {
    ...invitation,
    roleName: role?.name,
    tenantName: tenant?.name,
    tenantSlug: tenant?.slug,
    invitedByName,
  };
}

/**
 * Finds pending invitation by email.
 * @param tenantId - Input parameter.
 * @param email - Input parameter.
 * @param executor - Input parameter.
 */
export async function findPendingInvitationByEmail(
  tenantId: string,
  email: string,
  executor: DbExecutor = tenantDb(),
): Promise<TenantInvitation | null> {
  assertTenantScope(tenantId);
  const [row] = await executor
    .select()
    .from(tenantInvitations)
    .where(
      and(
        eq(tenantInvitations.tenantId, tenantId),
        sql`lower(${tenantInvitations.email}) = lower(${email})`,
        eq(tenantInvitations.status, 'PENDING'),
      ),
    )
    .limit(1);

  return row ?? null;
}

/**
 * Finds invitation by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param executor - Input parameter.
 */
export async function findInvitationById(
  tenantId: string,
  id: string,
  executor: DbExecutor = tenantDb(),
): Promise<InvitationWithDetails | null> {
  assertTenantScope(tenantId);
  const columns = getTableColumns(tenantInvitations);
  const policyWhere = await resourcePolicyWhere(tenantId, 'invitations', columns);
  const actionFlags = await invitationActionColumns(tenantId);
  const [invitation] = await executor
    .select({
      ...columns,
      canRevoke: actionFlags.canRevoke,
      canResend: actionFlags.canResend,
    })
    .from(tenantInvitations)
    .where(and(eq(tenantInvitations.tenantId, tenantId), eq(tenantInvitations.id, id), policyWhere))
    .limit(1);

  if (!invitation) return null;

  const [role] = await executor
    .select({ name: roles.name })
    .from(roles)
    .where(eq(roles.id, invitation.roleId))
    .limit(1);

  const primaryDb = primaryDbHandle();
  const [tenant] = await primaryDb
    .select({ name: tenants.name, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  let invitedByName: string | null = null;
  if (invitation.invitedByUserId) {
    const [inviter] = await primaryDb
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, invitation.invitedByUserId))
      .limit(1);
    invitedByName = inviter
      ? [inviter.firstName, inviter.lastName].filter(Boolean).join(' ')
      : null;
  }

  return {
    ...invitation,
    roleName: role?.name,
    tenantName: tenant?.name,
    tenantSlug: tenant?.slug,
    invitedByName,
  };
}

/**
 * Lists invitations.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function listInvitations(
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<InvitationWithDetails[]> {
  assertTenantScope(tenantId);
  const columns = getTableColumns(tenantInvitations);
  const policyWhere = await resourcePolicyWhere(tenantId, 'invitations', columns);
  const actionFlags = await invitationActionColumns(tenantId);
  const items = await executor
    .select({
      ...columns,
      canRevoke: actionFlags.canRevoke,
      canResend: actionFlags.canResend,
    })
    .from(tenantInvitations)
    .where(and(eq(tenantInvitations.tenantId, tenantId), policyWhere))
    .orderBy(desc(tenantInvitations.createdAt));

  if (!items || items.length === 0) return [];

  // Fetch roles from tenantDb
  const roleIds = [...new Set(items.map((i) => i.roleId))];
  const roleRows = roleIds.length
    ? await executor.select().from(roles).where(inArray(roles.id, roleIds))
    : [];
  const roleMap = new Map(roleRows.map((r) => [r.id, r.name]));

  // Fetch tenant details from primaryDb
  const primaryDb = primaryDbHandle();
  const [tenant] = await primaryDb
    .select({ name: tenants.name, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  // Attach inviter names from primaryDb
  const enriched = await attachUsers(items, 'invitedByUserId', 'inviter');

  return enriched.map((item) => ({
    ...item,
    roleName: roleMap.get(item.roleId),
    tenantName: tenant?.name,
    tenantSlug: tenant?.slug,
    invitedByName: item.inviter?.name ?? null,
  }));
}

/**
 * Creates invitation.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createInvitation(
  data: NewTenantInvitation,
  executor: DbExecutor = tenantDb(),
): Promise<TenantInvitation> {
  assertTenantScope(data.tenantId);
  const invitedByMemberId = await resolveActorMemberId(
    data.tenantId,
    data.invitedByUserId,
    executor,
  );
  const defaults = await memberOrgDefaults(
    data.tenantId,
    data.invitedByUserId ?? undefined,
    executor,
  );
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, executor);
  await enforceProposedResource('invitations', {
    ...data,
    ...scope,
    invitedByMemberId,
  });
  const [record] = await executor
    .insert(tenantInvitations)
    .values({ ...data, ...scope, invitedByMemberId })
    .returning();
  if (!record) throw new Error('Failed to create invitation record');
  return record;
}

/**
 * Updates invitation.
 * @param id - Input parameter.
 * @param data - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateInvitation(
  id: string,
  data: Partial<NewTenantInvitation>,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<TenantInvitation | null> {
  assertTenantScope(tenantId);
  const conditions = [eq(tenantInvitations.id, id)];
  if (tenantId) {
    conditions.push(eq(tenantInvitations.tenantId, tenantId));
  }

  const [record] = await executor
    .update(tenantInvitations)
    .set(data)
    .where(and(...conditions))
    .returning();

  return record ?? null;
}

/**
 * Revokes invitation.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param executor - Input parameter.
 */
export async function revokeInvitation(
  tenantId: string,
  id: string,
  executor: DbExecutor = tenantDb(),
): Promise<TenantInvitation | null> {
  assertTenantScope(tenantId);
  const [record] = await executor
    .update(tenantInvitations)
    .set({
      status: 'REVOKED',
      revokedAt: new Date(),
    })
    .where(and(eq(tenantInvitations.tenantId, tenantId), eq(tenantInvitations.id, id)))
    .returning();

  return record ?? null;
}

/**
 * Creates user in central Identity Registry (Primary DB ALWAYS)
 */
export async function createInvitedUser(data: {
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string;
}): Promise<User> {
  const primaryDb = primaryDbHandle();
  const [createdUser] = await primaryDb
    .insert(users)
    .values({
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      passwordHash: data.passwordHash,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    })
    .returning();

  if (!createdUser) throw new Error('Failed to create user account');
  return createdUser;
}

/**
 * Executes membership acceptance in tenant database
 */
export async function executeAcceptanceTransaction(
  data: {
    tenantId: string;
    userId: string;
    roleId: string;
    invitationId: string;
    memberMetadata?: {
      memberCode?: string | null;
      phone?: string | null;
      jobTitle?: string | null;
      department?: string | null;
      primaryDepartmentId?: string | null;
      shiftId?: string | null;
    };
  },
  executor: DbExecutor = tenantDb(),
): Promise<{ memberId: string }> {
  assertTenantScope(data.tenantId);
  return executor.transaction(async (tx: DbExecutor) => {
    // 0. Atomically consume PENDING invitation first to prevent concurrent acceptance races
    const [consumed] = await tx
      .update(tenantInvitations)
      .set({
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        acceptedByUserId: data.userId,
      })
      .where(
        and(
          eq(tenantInvitations.id, data.invitationId),
          eq(tenantInvitations.tenantId, data.tenantId),
          eq(tenantInvitations.status, 'PENDING'),
        ),
      )
      .returning();

    if (!consumed) {
      throw AppError.badRequest('This invitation has already been accepted or revoked');
    }

    // 1. Check if membership exists
    const [existingMember] = await tx
      .select()
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, data.tenantId), eq(tenantMembers.userId, data.userId)))
      .limit(1);

    let memberId: string;

    if (existingMember) {
      await tx
        .update(tenantMembers)
        .set({
          status: 'ACTIVE',
          deletedAt: null,
          ...(data.memberMetadata?.memberCode
            ? { memberCode: data.memberMetadata.memberCode }
            : {}),
          ...(data.memberMetadata?.phone ? { phone: data.memberMetadata.phone } : {}),
          ...(data.memberMetadata?.jobTitle ? { jobTitle: data.memberMetadata.jobTitle } : {}),
          ...(data.memberMetadata?.department
            ? { department: data.memberMetadata.department }
            : {}),
          ...(data.memberMetadata?.primaryDepartmentId
            ? { primaryDepartmentId: data.memberMetadata.primaryDepartmentId }
            : {}),
          ...(data.memberMetadata?.shiftId ? { shiftId: data.memberMetadata.shiftId } : {}),
        })
        .where(
          and(eq(tenantMembers.tenantId, data.tenantId), eq(tenantMembers.id, existingMember.id)),
        );
      memberId = existingMember.id;
    } else {
      const [newMember] = await tx
        .insert(tenantMembers)
        .values({
          tenantId: data.tenantId,
          userId: data.userId,
          status: 'ACTIVE',
          memberCode: data.memberMetadata?.memberCode ?? null,
          phone: data.memberMetadata?.phone ?? null,
          jobTitle: data.memberMetadata?.jobTitle ?? null,
          department: data.memberMetadata?.department ?? null,
          primaryDepartmentId: data.memberMetadata?.primaryDepartmentId ?? null,
          shiftId: data.memberMetadata?.shiftId ?? null,
        })
        .returning();
      memberId = newMember!.id;
    }

    // 2. Assign role granted by invitation
    await tx
      .insert(tenantMemberRoles)
      .values({ memberId, roleId: data.roleId, tenantId: data.tenantId })
      .onConflictDoNothing();

    return { memberId };
  });
}
