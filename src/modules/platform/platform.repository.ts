import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';

import { db, type DbExecutor } from '@/config/db';
import {
  plans,
  platformAuditLogs,
  platformPermissions,
  platformRolePermissions,
  platformRoles,
  platformStaff,
  platformSupportSessions,
  publicPlatformStaff,
  subscriptions,
  tenantBrandings,
  tenantDbOperations,
  tenantMembers,
  tenants,
  tenantSettings,
  userGroupMembers,
  userGroupPlatformRoles,
  userGroups,
  users,
  type NewPlatformAuditLog,
  type NewPlatformRole,
  type NewPlatformStaff,
  type NewPlatformSupportSession,
  type NewSubscription,
  type NewTenant,
  type NewTenantDbOperation,
  type PlatformPermission,
  type PlatformRole,
  type PlatformStaff,
} from '@/db/schema/index';
import { attachUsers } from '@/lib/attach-users';
import { platformPolicyWhere } from '@/modules/access/pbac/context/platform-policy.context';
import { computeAuditRowHash } from '@/modules/audit/audit.crypto';

import type {
  ListPlatformTenantsQueryDto,
  ListStaffQueryDto,
  ListSupportSessionsQueryDto,
  ListTenantDatabasesQueryDto,
  QueryPlatformAuditLogsDto,
  UpdateStaffDto,
} from './platform.dto';

/**
 * Handles consume platform recovery code.
 */
export async function consumePlatformRecoveryCode(
  staffId: string,
  expectedCodes: string[],
  usedIndex: number,
): Promise<boolean> {
  const [updated] = await db
    .update(platformStaff)
    .set({ twoFactorRecoveryCodes: expectedCodes.filter((_, index) => index !== usedIndex) })
    .where(
      and(
        eq(platformStaff.id, staffId),
        sql`${platformStaff.twoFactorRecoveryCodes}::jsonb = ${JSON.stringify(expectedCodes)}::jsonb`,
      ),
    )
    .returning({ id: platformStaff.id });
  return Boolean(updated);
}

// ==========================================
// 1. Platform Staff Queries
// ==========================================

/**
 * Finds staff by email.
 */
export async function findStaffByEmail(email: string): Promise<PlatformStaff | null> {
  const [staff] = await db
    .select()
    .from(platformStaff)
    .where(eq(platformStaff.email, email))
    .limit(1);
  return staff ?? null;
}

/**
 * Finds staff by id.
 */
export async function findStaffById(id: string) {
  const [staff] = await db
    .select({
      id: platformStaff.id,
      userId: platformStaff.userId,
      email: platformStaff.email,
      displayName: platformStaff.displayName,
      avatarUrl: platformStaff.avatarUrl,
      employeeCode: platformStaff.employeeCode,
      department: platformStaff.department,
      jobTitle: platformStaff.jobTitle,
      status: platformStaff.status,
      roleId: platformStaff.roleId,
      roleKey: platformRoles.key,
      roleName: platformRoles.name,
      invitedAt: platformStaff.invitedAt,
      invitationMessage: platformStaff.invitationMessage,
      twoFactorEnabledAt: platformStaff.twoFactorEnabledAt,
      lastLoginAt: platformStaff.lastLoginAt,
      createdAt: platformStaff.createdAt,
      updatedAt: platformStaff.updatedAt,
    })
    .from(platformStaff)
    .leftJoin(platformRoles, eq(platformStaff.roleId, platformRoles.id))
    .where(eq(platformStaff.id, id))
    .limit(1);
  return staff ?? null;
}

/**
 * Finds staff by invite token hash.
 */
export async function findStaffByInviteTokenHash(tokenHash: string): Promise<PlatformStaff | null> {
  const [staff] = await db
    .select()
    .from(platformStaff)
    .where(eq(platformStaff.inviteTokenHash, tokenHash))
    .limit(1);
  return staff ?? null;
}

/**
 * Finds staff by employee code.
 */
export async function findStaffByEmployeeCode(employeeCode: string): Promise<PlatformStaff | null> {
  const [staff] = await db
    .select()
    .from(platformStaff)
    .where(eq(platformStaff.employeeCode, employeeCode))
    .limit(1);
  return staff ?? null;
}

/**
 * Finds full staff by id.
 */
export async function findFullStaffById(id: string): Promise<PlatformStaff | null> {
  const [staff] = await db.select().from(platformStaff).where(eq(platformStaff.id, id)).limit(1);
  return staff ?? null;
}

/**
 * Enables platform two factor.
 */
export async function enablePlatformTwoFactor(
  staffId: string,
  encryptedSecret: string,
  recoveryCodes: string[],
) {
  const [updated] = await db
    .update(platformStaff)
    .set({
      twoFactorSecret: encryptedSecret,
      twoFactorEnabledAt: new Date(),
      twoFactorRecoveryCodes: recoveryCodes,
    })
    .where(eq(platformStaff.id, staffId))
    .returning(publicPlatformStaff);
  return updated ?? null;
}

/**
 * Disables platform two factor.
 */
export async function disablePlatformTwoFactor(staffId: string) {
  const [updated] = await db
    .update(platformStaff)
    .set({
      twoFactorSecret: null,
      twoFactorEnabledAt: null,
      twoFactorRecoveryCodes: null,
    })
    .where(eq(platformStaff.id, staffId))
    .returning(publicPlatformStaff);
  return updated ?? null;
}

/**
 * Updates platform recovery codes.
 */
export async function updatePlatformRecoveryCodes(staffId: string, recoveryCodes: string[]) {
  const [updated] = await db
    .update(platformStaff)
    .set({
      twoFactorRecoveryCodes: recoveryCodes,
    })
    .where(eq(platformStaff.id, staffId))
    .returning(publicPlatformStaff);
  return updated ?? null;
}

/**
 * Finds staff paginated.
 */
export async function findStaffPaginated(filters: ListStaffQueryDto) {
  const conditions = [];

  const searchTerm = filters?.search || filters?.q;
  if (searchTerm) {
    const pattern = `%${searchTerm.toLowerCase()}%`;
    conditions.push(
      or(
        ilike(platformStaff.displayName, pattern),
        ilike(platformStaff.email, pattern),
        ilike(platformStaff.employeeCode, pattern),
      ),
    );
  }
  if (filters?.department) {
    conditions.push(ilike(platformStaff.department, `%${filters.department}%`));
  }
  if (filters?.employeeCode) {
    conditions.push(eq(platformStaff.employeeCode, filters.employeeCode));
  }
  if (filters?.status) {
    conditions.push(eq(platformStaff.status, filters.status));
  }
  if (filters?.roleId) {
    conditions.push(eq(platformStaff.roleId, filters.roleId));
  }
  if (filters?.startDate) {
    conditions.push(gte(platformStaff.createdAt, new Date(filters.startDate)));
  }
  if (filters?.endDate) {
    conditions.push(lte(platformStaff.createdAt, new Date(filters.endDate)));
  }

  conditions.push(platformPolicyWhere('platform_staff') ?? sql`true`);
  const whereClause = conditions.length ? and(...conditions) : undefined;

  const staffSortColumns = {
    displayName: platformStaff.displayName,
    email: platformStaff.email,
    employeeCode: platformStaff.employeeCode,
    department: platformStaff.department,
    status: platformStaff.status,
    lastLoginAt: platformStaff.lastLoginAt,
  } as const;
  const sortKey = filters?.sortBy as keyof typeof staffSortColumns | undefined;
  const sortCol = (sortKey ? staffSortColumns[sortKey] : undefined) ?? platformStaff.createdAt;

  const orderExpr = filters?.sortOrder === 'asc' ? asc(sortCol) : desc(sortCol);

  const [items, totalResult] = await Promise.all([
    db
      .select({
        id: platformStaff.id,
        userId: platformStaff.userId,
        email: platformStaff.email,
        displayName: platformStaff.displayName,
        employeeCode: platformStaff.employeeCode,
        department: platformStaff.department,
        jobTitle: platformStaff.jobTitle,
        status: platformStaff.status,
        roleId: platformStaff.roleId,
        roleKey: platformRoles.key,
        roleName: platformRoles.name,
        invitedAt: platformStaff.invitedAt,
        lastLoginAt: platformStaff.lastLoginAt,
        createdAt: platformStaff.createdAt,
      })
      .from(platformStaff)
      .leftJoin(platformRoles, eq(platformStaff.roleId, platformRoles.id))
      .where(whereClause)
      .orderBy(orderExpr)
      .offset((filters.page - 1) * filters.limit)
      .limit(filters.limit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformStaff)
      .where(whereClause),
  ]);

  return {
    items,
    total: totalResult[0]?.count ?? 0,
    page: filters.page,
    limit: filters.limit,
  };
}

/**
 * Creates staff.
 */
export async function createStaff(data: NewPlatformStaff) {
  const [created] = await db.insert(platformStaff).values(data).returning(publicPlatformStaff);
  if (!created) throw new Error('Failed to create platform staff record');
  return created;
}

/**
 * Updates staff.
 */
export async function updateStaff(
  id: string,
  data: UpdateStaffDto & {
    passwordHash?: string;
    userId?: string | null;
    inviteTokenHash?: string | null;
    inviteExpiresAt?: Date | null;
  },
) {
  const [updated] = await db
    .update(platformStaff)
    .set({
      ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
      ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
      ...(data.employeeCode !== undefined ? { employeeCode: data.employeeCode } : {}),
      ...(data.department !== undefined ? { department: data.department } : {}),
      ...(data.jobTitle !== undefined ? { jobTitle: data.jobTitle } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.roleId !== undefined ? { roleId: data.roleId } : {}),
      ...(data.passwordHash !== undefined ? { passwordHash: data.passwordHash } : {}),
      ...(data.userId !== undefined ? { userId: data.userId } : {}),
      ...(data.inviteTokenHash !== undefined ? { inviteTokenHash: data.inviteTokenHash } : {}),
      ...(data.inviteExpiresAt !== undefined ? { inviteExpiresAt: data.inviteExpiresAt } : {}),
    })
    .where(eq(platformStaff.id, id))
    .returning(publicPlatformStaff);
  return updated ?? null;
}

/**
 * Updates staff last login.
 */
export async function updateStaffLastLogin(id: string) {
  await db.update(platformStaff).set({ lastLoginAt: new Date() }).where(eq(platformStaff.id, id));
}

// ==========================================
// 2. Platform Roles & Permissions Queries
// ==========================================

/** Lists roles. */
export async function listRoles() {
  const roles = await db
    .select()
    .from(platformRoles)
    .where(platformPolicyWhere('platform_roles'))
    .orderBy(desc(platformRoles.createdAt));

  const roleIds = roles.map((r) => r.id);
  if (!roleIds.length) return [];

  const rolePermRows = await db
    .select({
      roleId: platformRolePermissions.roleId,
      permissionKey: platformPermissions.key,
      permissionName: platformPermissions.name,
    })
    .from(platformRolePermissions)
    .innerJoin(
      platformPermissions,
      eq(platformRolePermissions.permissionId, platformPermissions.id),
    )
    .where(inArray(platformRolePermissions.roleId, roleIds));

  const permMap = new Map<string, string[]>();
  for (const row of rolePermRows) {
    if (!permMap.has(row.roleId)) {
      permMap.set(row.roleId, []);
    }
    permMap.get(row.roleId)!.push(row.permissionKey);
  }

  return roles.map((r) => ({
    ...r,
    permissions: permMap.get(r.id) ?? [],
  }));
}

/**
 * Finds role by id.
 */
export async function findRoleById(id: string) {
  const [role] = await db.select().from(platformRoles).where(eq(platformRoles.id, id)).limit(1);
  return role ?? null;
}

/**
 * Finds role by key.
 */
export async function findRoleByKey(key: string) {
  const [role] = await db.select().from(platformRoles).where(eq(platformRoles.key, key)).limit(1);
  return role ?? null;
}

/**
 * Retrieves role permission keys.
 */
export async function getRolePermissionKeys(roleId: string): Promise<string[]> {
  const rows = await db
    .select({ key: platformPermissions.key })
    .from(platformRolePermissions)
    .innerJoin(
      platformPermissions,
      eq(platformRolePermissions.permissionId, platformPermissions.id),
    )
    .where(eq(platformRolePermissions.roleId, roleId));
  return rows.map((r) => r.key);
}

/**
 * Resolves all distinct platform permission keys for a staff member across
 * both their direct primary role and active platform user groups.
 */
export async function getEffectiveStaffPermissionKeys(
  staffId: string,
  directRoleId: string,
): Promise<string[]> {
  const groupRoleRows = await db
    .selectDistinct({ roleId: userGroupPlatformRoles.roleId })
    .from(userGroupMembers)
    .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
    .innerJoin(userGroupPlatformRoles, eq(userGroupMembers.groupId, userGroupPlatformRoles.groupId))
    .innerJoin(platformRoles, eq(userGroupPlatformRoles.roleId, platformRoles.id))
    .where(
      and(
        eq(userGroupMembers.staffId, staffId),
        eq(userGroups.scope, 'PLATFORM'),
        eq(userGroups.status, 'ACTIVE'),
        eq(platformRoles.isActive, true),
      ),
    );

  const roleIds = Array.from(new Set([directRoleId, ...groupRoleRows.map((r) => r.roleId)])).filter(
    Boolean,
  );
  if (roleIds.length === 0) return [];

  const permRows = await db
    .selectDistinct({ key: platformPermissions.key })
    .from(platformRolePermissions)
    .innerJoin(
      platformPermissions,
      eq(platformRolePermissions.permissionId, platformPermissions.id),
    )
    .where(inArray(platformRolePermissions.roleId, roleIds));

  return permRows.map((r) => r.key);
}

/** Lists permissions. */
export async function listPermissions(): Promise<PlatformPermission[]> {
  return db
    .select()
    .from(platformPermissions)
    .orderBy(platformPermissions.resource, platformPermissions.action);
}

/**
 * Finds permissions by keys.
 */
export async function findPermissionsByKeys(keys: string[]) {
  if (!keys.length) return [];
  return db.select().from(platformPermissions).where(inArray(platformPermissions.key, keys));
}

/**
 * Creates role.
 */
export async function createRole(data: NewPlatformRole, permissionIds: string[]) {
  return db.transaction(async (tx) => {
    const [role] = await tx.insert(platformRoles).values(data).returning();
    if (!role) throw new Error('Failed to create platform role record');
    if (permissionIds.length) {
      await tx.insert(platformRolePermissions).values(
        permissionIds.map((permissionId) => ({
          roleId: role.id,
          permissionId,
        })),
      );
    }
    return role;
  });
}

/**
 * Updates role.
 */
export async function updateRole(
  id: string,
  data: Partial<PlatformRole>,
  permissionIds?: string[],
) {
  return db.transaction(async (tx) => {
    const [role] = await tx
      .update(platformRoles)
      .set(data)
      .where(eq(platformRoles.id, id))
      .returning();

    if (permissionIds !== undefined) {
      await tx.delete(platformRolePermissions).where(eq(platformRolePermissions.roleId, id));

      if (permissionIds.length) {
        await tx.insert(platformRolePermissions).values(
          permissionIds.map((permissionId) => ({
            roleId: id,
            permissionId,
          })),
        );
      }
    }
    return role;
  });
}

/**
 * Counts active staff assigned directly to a platform role.
 */
export async function countStaffAssignedToRole(roleId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(platformStaff)
    .where(eq(platformStaff.roleId, roleId));
  return Number(row?.count ?? 0);
}

/**
 * Deletes a custom platform role and its permission/group bindings.
 */
export async function deleteRole(id: string) {
  return db.transaction(async (tx) => {
    await tx.delete(platformRolePermissions).where(eq(platformRolePermissions.roleId, id));
    await tx.delete(userGroupPlatformRoles).where(eq(userGroupPlatformRoles.roleId, id));
    const [deleted] = await tx.delete(platformRoles).where(eq(platformRoles.id, id)).returning();
    return deleted ?? null;
  });
}

// ==========================================
// 3. Support Sessions
// ==========================================

/**
 * Creates support session.
 */
export async function createSupportSession(
  data: NewPlatformSupportSession,
  executor: DbExecutor = db,
) {
  const [session] = await executor.insert(platformSupportSessions).values(data).returning();
  if (!session) throw new Error('Failed to create support session record');
  return session;
}

/**
 * Finds support session by id.
 */
export async function findSupportSessionById(id: string) {
  const [session] = await db
    .select()
    .from(platformSupportSessions)
    .where(eq(platformSupportSessions.id, id))
    .limit(1);
  return session ?? null;
}

/**
 * Handles terminate support session.
 */
export async function terminateSupportSession(
  id: string,
  options?: { endedByStaffId?: string; endOutcome?: string; status?: 'TERMINATED' | 'EXPIRED' },
) {
  const [session] = await db
    .update(platformSupportSessions)
    .set({
      status: options?.status ?? 'TERMINATED',
      endedAt: new Date(),
      ...(options?.endedByStaffId ? { endedByStaffId: options.endedByStaffId } : {}),
      ...(options?.endOutcome ? { endOutcome: options.endOutcome } : {}),
    })
    .where(eq(platformSupportSessions.id, id))
    .returning();
  return session ?? null;
}

/**
 * Lists support sessions paginated.
 */
export async function listSupportSessionsPaginated(filters?: ListSupportSessionsQueryDto) {
  const page = filters?.page ?? 1;
  const limit = filters?.limit ?? 20;

  const conditions = [];

  if (filters?.tenantId) {
    conditions.push(eq(platformSupportSessions.tenantId, filters.tenantId));
  }
  if (filters?.staffId) {
    conditions.push(eq(platformSupportSessions.staffId, filters.staffId));
  }
  if (filters?.targetUserId) {
    conditions.push(eq(platformSupportSessions.targetUserId, filters.targetUserId));
  }
  if (filters?.status) {
    conditions.push(eq(platformSupportSessions.status, filters.status));
  }
  if (filters?.ticketRef) {
    conditions.push(ilike(platformSupportSessions.ticketRef, `%${filters.ticketRef.trim()}%`));
  }
  if (filters?.startDate) {
    conditions.push(gte(platformSupportSessions.startedAt, new Date(filters.startDate)));
  }
  if (filters?.endDate) {
    conditions.push(lte(platformSupportSessions.startedAt, new Date(filters.endDate)));
  }
  if (filters?.search) {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(platformSupportSessions.reason, term),
        ilike(platformSupportSessions.ticketRef, term),
        ilike(platformStaff.email, term),
        ilike(platformStaff.displayName, term),
        ilike(tenants.name, term),
        ilike(tenants.slug, term),
        ilike(users.email, term),
        ilike(users.firstName, term),
        ilike(users.lastName, term),
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [items, totalResult] = await Promise.all([
    db
      .select({
        id: platformSupportSessions.id,
        staffId: platformSupportSessions.staffId,
        staffEmail: platformStaff.email,
        staffDisplayName: platformStaff.displayName,
        tenantId: platformSupportSessions.tenantId,
        tenantName: tenants.name,
        tenantSlug: tenants.slug,
        mode: platformSupportSessions.mode,
        scope: platformSupportSessions.scope,
        targetUserId: platformSupportSessions.targetUserId,
        targetMemberId: platformSupportSessions.targetMemberId,
        targetUserEmail: users.email,
        targetUserFirstName: users.firstName,
        targetUserLastName: users.lastName,
        ticketRef: platformSupportSessions.ticketRef,
        reason: platformSupportSessions.reason,
        status: platformSupportSessions.status,
        expiresAt: platformSupportSessions.expiresAt,
        startedAt: platformSupportSessions.startedAt,
        endedAt: platformSupportSessions.endedAt,
      })
      .from(platformSupportSessions)
      .leftJoin(platformStaff, eq(platformSupportSessions.staffId, platformStaff.id))
      .leftJoin(tenants, eq(platformSupportSessions.tenantId, tenants.id))
      .leftJoin(tenantMembers, eq(platformSupportSessions.targetMemberId, tenantMembers.id))
      .leftJoin(
        users,
        or(eq(platformSupportSessions.targetUserId, users.id), eq(tenantMembers.userId, users.id)),
      )
      .where(whereClause)
      .orderBy(desc(platformSupportSessions.startedAt))
      .offset((page - 1) * limit)
      .limit(limit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformSupportSessions)
      .leftJoin(platformStaff, eq(platformSupportSessions.staffId, platformStaff.id))
      .leftJoin(tenants, eq(platformSupportSessions.tenantId, tenants.id))
      .leftJoin(tenantMembers, eq(platformSupportSessions.targetMemberId, tenantMembers.id))
      .leftJoin(
        users,
        or(eq(platformSupportSessions.targetUserId, users.id), eq(tenantMembers.userId, users.id)),
      )
      .where(whereClause),
  ]);

  return {
    items,
    total: totalResult[0]?.count ?? 0,
    page,
    limit,
  };
}

/**
 * Lists tenant support sessions.
 */
export async function listTenantSupportSessions(tenantId: string) {
  return db
    .select({
      id: platformSupportSessions.id,
      staffId: platformSupportSessions.staffId,
      staffEmail: platformStaff.email,
      staffDisplayName: platformStaff.displayName,
      mode: platformSupportSessions.mode,
      scope: platformSupportSessions.scope,
      targetUserId: platformSupportSessions.targetUserId,
      targetMemberId: platformSupportSessions.targetMemberId,
      targetUserEmail: users.email,
      targetUserFirstName: users.firstName,
      targetUserLastName: users.lastName,
      reason: platformSupportSessions.reason,
      ticketRef: platformSupportSessions.ticketRef,
      status: platformSupportSessions.status,
      startedAt: platformSupportSessions.startedAt,
      endedAt: platformSupportSessions.endedAt,
      expiresAt: platformSupportSessions.expiresAt,
    })
    .from(platformSupportSessions)
    .leftJoin(platformStaff, eq(platformSupportSessions.staffId, platformStaff.id))
    .leftJoin(tenantMembers, eq(platformSupportSessions.targetMemberId, tenantMembers.id))
    .leftJoin(
      users,
      or(eq(platformSupportSessions.targetUserId, users.id), eq(tenantMembers.userId, users.id)),
    )
    .where(eq(platformSupportSessions.tenantId, tenantId))
    .orderBy(desc(platformSupportSessions.startedAt));
}

// ==========================================
// 4. Platform Audit Trail
// ==========================================

/**
 * Logs platform action with tamper-evident SHA-256 hash chaining.
 */
export async function logPlatformAction(data: NewPlatformAuditLog) {
  try {
    const [latest] = await db
      .select({ rowHash: platformAuditLogs.rowHash })
      .from(platformAuditLogs)
      .orderBy(desc(platformAuditLogs.createdAt), desc(platformAuditLogs.id))
      .limit(1);

    const createdAt = new Date();
    const prevHash = latest?.rowHash ?? null;
    const rowHash = computeAuditRowHash(prevHash, {
      tenantId: data.tenantId ?? null,
      action: data.action,
      actorUserId: data.actorStaffId ?? null,
      actorEmail: data.actorEmail ?? null,
      actorType: 'PLATFORM_STAFF',
      source: 'PLATFORM',
      result: 'SUCCESS',
      entityType: data.targetType,
      entityId: data.targetId ?? null,
      createdAt,
    });

    const [log] = await db
      .insert(platformAuditLogs)
      .values({ ...data, createdAt, prevHash, rowHash })
      .returning();
    return log;
  } catch (err) {
    // Non-blocking fallback to protect business flow while preserving visibility
    console.error('Failed to write platform audit log:', err);
    return null;
  }
}

function buildPlatformAuditConditions(
  filters: Partial<QueryPlatformAuditLogsDto>,
  actor?: { staffId: string; roleKey?: string },
) {
  const conditions = [];
  if (actor?.roleKey === 'SUPPORT_STAFF') {
    conditions.push(eq(platformAuditLogs.actorStaffId, actor.staffId));
  }
  if (filters?.actorStaffId)
    conditions.push(eq(platformAuditLogs.actorStaffId, filters.actorStaffId));
  if (filters?.action) conditions.push(eq(platformAuditLogs.action, filters.action));
  if (filters?.targetType) conditions.push(eq(platformAuditLogs.targetType, filters.targetType));
  if (filters?.targetId) conditions.push(eq(platformAuditLogs.targetId, filters.targetId));
  if (filters?.tenantId) conditions.push(eq(platformAuditLogs.tenantId, filters.tenantId));
  if (filters?.startDate) {
    conditions.push(gte(platformAuditLogs.createdAt, new Date(filters.startDate)));
  }
  if (filters?.endDate) {
    const end = new Date(filters.endDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(filters.endDate.trim())) {
      end.setUTCHours(23, 59, 59, 999);
    }
    conditions.push(lte(platformAuditLogs.createdAt, end));
  }
  if (filters?.search?.trim()) {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(platformAuditLogs.action, term),
        ilike(platformAuditLogs.targetType, term),
        ilike(platformAuditLogs.targetId, term),
        ilike(platformStaff.email, term),
        ilike(platformStaff.displayName, term),
        ilike(tenants.name, term),
        ilike(tenants.slug, term),
      )!,
    );
  }
  conditions.push(platformPolicyWhere('platform_audit') ?? sql`true`);
  return conditions.length ? and(...conditions) : undefined;
}

/**
 * Handles query platform audit logs.
 */
export async function queryPlatformAuditLogs(
  filters: QueryPlatformAuditLogsDto,
  actor?: { staffId: string; roleKey?: string },
) {
  const whereClause = buildPlatformAuditConditions(filters, actor);

  const [items, totalResult] = await Promise.all([
    db
      .select({
        id: platformAuditLogs.id,
        actorStaffId: platformAuditLogs.actorStaffId,
        staffDisplayName: platformStaff.displayName,
        staffEmail: platformStaff.email,
        action: platformAuditLogs.action,
        targetType: platformAuditLogs.targetType,
        targetId: platformAuditLogs.targetId,
        tenantId: platformAuditLogs.tenantId,
        tenantName: tenants.name,
        tenantSlug: tenants.slug,
        metadata: platformAuditLogs.metadata,
        requestId: platformAuditLogs.requestId,
        ipAddress: platformAuditLogs.ipAddress,
        userAgent: platformAuditLogs.userAgent,
        createdAt: platformAuditLogs.createdAt,
      })
      .from(platformAuditLogs)
      .leftJoin(platformStaff, eq(platformAuditLogs.actorStaffId, platformStaff.id))
      .leftJoin(tenants, eq(platformAuditLogs.tenantId, tenants.id))
      .where(whereClause)
      .orderBy(desc(platformAuditLogs.createdAt))
      .offset((filters.page - 1) * filters.limit)
      .limit(filters.limit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformAuditLogs)
      .leftJoin(platformStaff, eq(platformAuditLogs.actorStaffId, platformStaff.id))
      .leftJoin(tenants, eq(platformAuditLogs.tenantId, tenants.id))
      .where(whereClause),
  ]);

  return {
    items,
    total: totalResult[0]?.count ?? 0,
    page: filters.page,
    limit: filters.limit,
  };
}

/**
 * Exports filtered platform audit logs as RFC-4180 CSV.
 */
export async function exportPlatformAuditLogsCsv(
  filters: Partial<QueryPlatformAuditLogsDto>,
  actor?: { staffId: string; roleKey?: string },
): Promise<{ content: string; filename: string; count: number }> {
  const whereClause = buildPlatformAuditConditions(filters, actor);
  const rows = await db
    .select({
      id: platformAuditLogs.id,
      createdAt: platformAuditLogs.createdAt,
      action: platformAuditLogs.action,
      targetType: platformAuditLogs.targetType,
      targetId: platformAuditLogs.targetId,
      actorStaffId: platformAuditLogs.actorStaffId,
      staffDisplayName: platformStaff.displayName,
      staffEmail: platformStaff.email,
      tenantId: platformAuditLogs.tenantId,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
      ipAddress: platformAuditLogs.ipAddress,
      requestId: platformAuditLogs.requestId,
      rowHash: platformAuditLogs.rowHash,
    })
    .from(platformAuditLogs)
    .leftJoin(platformStaff, eq(platformAuditLogs.actorStaffId, platformStaff.id))
    .leftJoin(tenants, eq(platformAuditLogs.tenantId, tenants.id))
    .where(whereClause)
    .orderBy(desc(platformAuditLogs.createdAt))
    .limit(1000);

  const csvCell = (val: unknown) => {
    const s = val == null ? '' : val instanceof Date ? val.toISOString() : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = [
    'timestamp',
    'id',
    'action',
    'targetType',
    'targetId',
    'actorStaffId',
    'staffName',
    'staffEmail',
    'tenantId',
    'tenantName',
    'ipAddress',
    'requestId',
    'rowHash',
  ].join(',');
  const lines = rows.map((row) =>
    [
      row.createdAt,
      row.id,
      row.action,
      row.targetType,
      row.targetId,
      row.actorStaffId,
      row.staffDisplayName,
      row.staffEmail,
      row.tenantId,
      row.tenantName,
      row.ipAddress,
      row.requestId,
      row.rowHash,
    ]
      .map(csvCell)
      .join(','),
  );

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return {
    content: [header, ...lines].join('\n'),
    filename: `platform-audit-logs-${stamp}.csv`,
    count: rows.length,
  };
}

/**
 * Verifies the tamper-evident SHA-256 hash chain over platform audit logs.
 */
export async function verifyPlatformAuditChain(fromDate?: Date, toDate?: Date) {
  const conditions = [];
  if (fromDate) conditions.push(gte(platformAuditLogs.createdAt, fromDate));
  if (toDate) conditions.push(lte(platformAuditLogs.createdAt, toDate));
  const whereClause = conditions.length ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(platformAuditLogs)
    .where(whereClause)
    .orderBy(asc(platformAuditLogs.createdAt), asc(platformAuditLogs.id));

  let lastHash: string | null = null;
  let totalChecked = 0;

  for (const row of rows) {
    totalChecked++;
    if (lastHash !== null && row.prevHash && row.prevHash !== lastHash) {
      return {
        verified: false,
        totalChecked,
        brokenAtId: row.id,
        expectedPrevHash: lastHash,
        actualPrevHash: row.prevHash,
        error: `Hash chain broken at row ${row.id}`,
      };
    }

    const computed = computeAuditRowHash(row.prevHash, {
      tenantId: row.tenantId ?? null,
      action: row.action,
      actorUserId: row.actorStaffId ?? null,
      actorEmail: row.actorEmail ?? null,
      actorType: 'PLATFORM_STAFF',
      source: 'PLATFORM',
      result: 'SUCCESS',
      entityType: row.targetType,
      entityId: row.targetId ?? null,
      createdAt: row.createdAt,
    });

    if (row.rowHash && row.rowHash !== computed) {
      return {
        verified: false,
        totalChecked,
        brokenAtId: row.id,
        error: `Row hash mismatch at row ${row.id}`,
      };
    }

    lastHash = row.rowHash ?? computed;
  }

  return { verified: true, totalChecked };
}

// ==========================================
// 5. Platform Tenant Lifecycle & Oversight Queries
// ==========================================

/**
 * Finds tenants paginated.
 */
export async function findTenantsPaginated(filters: ListPlatformTenantsQueryDto) {
  const conditions = [isNull(tenants.deletedAt)];

  if (filters?.status) {
    conditions.push(eq(tenants.status, filters.status));
  }
  if (filters?.provisioningStatus) {
    conditions.push(eq(tenants.provisioningStatus, filters.provisioningStatus));
  }
  if (filters?.country) {
    conditions.push(eq(tenants.country, filters.country));
  }
  if (filters?.region) {
    conditions.push(eq(tenants.region, filters.region));
  }
  if (filters?.plan) {
    conditions.push(eq(tenants.plan, filters.plan));
  }
  if (filters?.databaseMode) {
    conditions.push(eq(tenants.databaseMode, filters.databaseMode));
  }

  const searchKeyword = (filters?.search || filters?.q)?.trim();
  if (searchKeyword) {
    const searchPattern = `%${searchKeyword.toLowerCase()}%`;
    conditions.push(
      or(
        ilike(tenants.name, searchPattern),
        ilike(tenants.slug, searchPattern),
        ilike(tenants.legalName, searchPattern),
        ilike(tenants.tenantCode, searchPattern),
      )!,
    );
  }

  conditions.push(platformPolicyWhere('tenants') ?? sql`true`);
  const whereClause = and(...conditions);

  // Sorting
  const sortOrder = filters?.sortOrder === 'asc' ? asc : desc;
  let orderColumn;
  switch (filters?.sortBy) {
    case 'name':
      orderColumn = sortOrder(tenants.name);
      break;
    case 'slug':
      orderColumn = sortOrder(tenants.slug);
      break;
    case 'legalName':
      orderColumn = sortOrder(tenants.legalName);
      break;
    case 'tenantCode':
      orderColumn = sortOrder(tenants.tenantCode);
      break;
    case 'status':
      orderColumn = sortOrder(tenants.status);
      break;
    case 'plan':
      orderColumn = sortOrder(tenants.plan);
      break;
    case 'trialEndsAt':
      orderColumn = sortOrder(tenants.trialEndsAt);
      break;
    case 'createdAt':
    default:
      orderColumn = sortOrder(tenants.createdAt);
      break;
  }

  const [items, totalResult] = await Promise.all([
    db
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        legalName: sql<string | null>`COALESCE(${tenantSettings.legalName}, ${tenants.legalName})`,
        tenantCode: tenants.tenantCode,
        country: sql<string | null>`COALESCE(${tenantSettings.country}, ${tenants.country})`,
        region: tenants.region,
        timezone: sql<string>`COALESCE(${tenantSettings.timezone}, ${tenants.timezone})`,
        locale: sql<string>`COALESCE(${tenantSettings.locale}, ${tenants.locale})`,
        currency: sql<string>`COALESCE(${tenantSettings.currency}, ${tenants.currency})`,
        status: tenants.status,
        provisioningStatus: tenants.provisioningStatus,
        provisioningStep: tenants.provisioningStep,
        trialEndsAt: tenants.trialEndsAt,
        plan: tenants.plan,
        databaseMode: tenants.databaseMode,
        createdAt: tenants.createdAt,
        updatedAt: tenants.updatedAt,
        memberCount:
          sql<number>`(SELECT count(*)::int FROM "TenantMember" tm WHERE tm."tenantId" = "Tenant"."id" AND tm."status" IN ('ACTIVE', 'INVITED'))`.as(
            'memberCount',
          ),
        ownerEmail: sql<
          string | null
        >`(SELECT u."email" FROM "TenantMember" tm JOIN "User" u ON tm."userId" = u."id" JOIN "TenantMemberRole" tmr ON tmr."memberId" = tm."id" JOIN "AppRole" r ON tmr."roleId" = r."id" WHERE tm."tenantId" = "Tenant"."id" AND lower(r."name") = 'owner' LIMIT 1)`.as(
          'ownerEmail',
        ),
        ownerName: sql<
          string | null
        >`(SELECT NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), '') FROM "TenantMember" tm JOIN "User" u ON tm."userId" = u."id" JOIN "TenantMemberRole" tmr ON tmr."memberId" = tm."id" JOIN "AppRole" r ON tmr."roleId" = r."id" WHERE tm."tenantId" = "Tenant"."id" AND lower(r."name") = 'owner' LIMIT 1)`.as(
          'ownerName',
        ),
        subscriptionId: subscriptions.id,
        subscriptionStatus: subscriptions.status,
      })
      .from(tenants)
      .leftJoin(tenantSettings, eq(tenants.id, tenantSettings.tenantId))
      .leftJoin(subscriptions, eq(tenants.id, subscriptions.tenantId))
      .where(whereClause)
      .orderBy(orderColumn)
      .offset((filters.page - 1) * filters.limit)
      .limit(filters.limit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(tenants)
      .where(whereClause),
  ]);

  return {
    items,
    total: totalResult[0]?.count ?? 0,
    page: filters.page,
    limit: filters.limit,
  };
}

export async function findTenantOptionsPaginated(filters: {
  search?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 50));
  const conditions = [isNull(tenants.deletedAt)];

  const searchKeyword = filters.search?.trim();
  if (searchKeyword) {
    const searchPattern = `%${searchKeyword.toLowerCase()}%`;
    conditions.push(
      or(
        ilike(tenants.name, searchPattern),
        ilike(tenants.slug, searchPattern),
        ilike(tenants.legalName, searchPattern),
      )!,
    );
  }

  conditions.push(platformPolicyWhere('tenants') ?? sql`true`);
  const whereClause = and(...conditions);

  const [items, totalResult] = await Promise.all([
    db
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        status: tenants.status,
        plan: tenants.plan,
      })
      .from(tenants)
      .where(whereClause)
      .orderBy(asc(tenants.name))
      .offset((page - 1) * limit)
      .limit(limit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(tenants)
      .where(whereClause),
  ]);

  return {
    items,
    total: totalResult[0]?.count ?? 0,
    page,
    limit,
  };
}

/**
 * Finds tenant detail by id.
 */
export async function findTenantDetailById(id: string) {
  const [tenant] = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      legalName: sql<string | null>`COALESCE(${tenantSettings.legalName}, ${tenants.legalName})`,
      tenantCode: tenants.tenantCode,
      country: sql<string | null>`COALESCE(${tenantSettings.country}, ${tenants.country})`,
      region: tenants.region,
      timezone: sql<string>`COALESCE(${tenantSettings.timezone}, ${tenants.timezone})`,
      locale: sql<string>`COALESCE(${tenantSettings.locale}, ${tenants.locale})`,
      currency: sql<string>`COALESCE(${tenantSettings.currency}, ${tenants.currency})`,
      supportEmail: sql<
        string | null
      >`COALESCE(${tenantSettings.supportEmail}, ${tenants.supportEmail})`,
      supportPhone: tenants.supportPhone,
      billingEmail: tenants.billingEmail,
      internalNote: tenants.internalNote,
      status: tenants.status,
      provisioningStatus: tenants.provisioningStatus,
      provisioningStep: tenants.provisioningStep,
      provisioningError: tenants.provisioningError,
      trialEndsAt: tenants.trialEndsAt,
      plan: tenants.plan,
      databaseMode: tenants.databaseMode,
      databaseKey: tenants.databaseKey,
      schemaVersion: tenants.schemaVersion,
      metadata: tenants.metadata,
      createdAt: tenants.createdAt,
      updatedAt: tenants.updatedAt,
      deletedAt: tenants.deletedAt,
      memberCount:
        sql<number>`(SELECT count(*)::int FROM "TenantMember" tm WHERE tm."tenantId" = "Tenant"."id" AND tm."status" IN ('ACTIVE', 'INVITED'))`.as(
          'memberCount',
        ),
      ownerEmail: sql<
        string | null
      >`(SELECT u."email" FROM "TenantMember" tm JOIN "User" u ON tm."userId" = u."id" JOIN "TenantMemberRole" tmr ON tmr."memberId" = tm."id" JOIN "AppRole" r ON tmr."roleId" = r."id" WHERE tm."tenantId" = "Tenant"."id" AND lower(r."name") = 'owner' LIMIT 1)`.as(
        'ownerEmail',
      ),
      ownerName: sql<
        string | null
      >`(SELECT NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), '') FROM "TenantMember" tm JOIN "User" u ON tm."userId" = u."id" JOIN "TenantMemberRole" tmr ON tmr."memberId" = tm."id" JOIN "AppRole" r ON tmr."roleId" = r."id" WHERE tm."tenantId" = "Tenant"."id" AND lower(r."name") = 'owner' LIMIT 1)`.as(
        'ownerName',
      ),
    })
    .from(tenants)
    .leftJoin(tenantSettings, eq(tenants.id, tenantSettings.tenantId))
    .where(and(eq(tenants.id, id), isNull(tenants.deletedAt)))
    .limit(1);

  if (!tenant) return null;

  const [subscription, branding] = await Promise.all([
    db
      .select({
        id: subscriptions.id,
        planId: subscriptions.planId,
        planName: plans.name,
        planCode: plans.key,
        status: subscriptions.status,
        currentPeriodStart: subscriptions.currentPeriodStart,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
        trialEndsAt: subscriptions.trialEndsAt,
      })
      .from(subscriptions)
      .leftJoin(plans, eq(subscriptions.planId, plans.id))
      .where(eq(subscriptions.tenantId, id))
      .limit(1),
    db
      .select({
        companyName: tenantBrandings.companyName,
        logoUrl: tenantBrandings.logoUrl,
        faviconUrl: tenantBrandings.faviconUrl,
        primaryColor: tenantBrandings.primaryColor,
        secondaryColor: tenantBrandings.secondaryColor,
        accentColor: tenantBrandings.accentColor,
        customDomain: tenantBrandings.customDomain,
        customDomainStatus: tenantBrandings.customDomainStatus,
        supportEmail: tenantBrandings.supportEmail,
      })
      .from(tenantBrandings)
      .where(eq(tenantBrandings.tenantId, id))
      .limit(1),
  ]);

  return {
    ...tenant,
    subscription: subscription[0] ?? null,
    branding: branding[0] ?? null,
  };
}

/**
 * Updates tenant platform fields.
 */
export async function updateTenantPlatformFields(
  id: string,
  data: Partial<NewTenant>,
  executor: DbExecutor = db,
) {
  const [updated] = await executor
    .update(tenants)
    .set({
      ...data,
      updatedAt: new Date(),
    })
    .where(and(eq(tenants.id, id), isNull(tenants.deletedAt)))
    .returning();
  return updated ?? null;
}

/**
 * Finds subscription by tenant id.
 */
export async function findSubscriptionByTenantId(tenantId: string) {
  const [subscription] = await db
    .select({
      id: subscriptions.id,
      tenantId: subscriptions.tenantId,
      planId: subscriptions.planId,
      status: subscriptions.status,
      currentPeriodStart: subscriptions.currentPeriodStart,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      trialEndsAt: subscriptions.trialEndsAt,
      planCode: plans.key,
      planName: plans.name,
    })
    .from(subscriptions)
    .leftJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.tenantId, tenantId))
    .limit(1);
  return subscription ?? null;
}

/**
 * Updates tenant subscription.
 */
export async function updateTenantSubscription(tenantId: string, data: Partial<NewSubscription>) {
  const [updated] = await db
    .update(subscriptions)
    .set({
      ...data,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.tenantId, tenantId))
    .returning();
  return updated ?? null;
}

/**
 * Finds tenant members.
 */
export async function findTenantMembers(tenantId: string) {
  return db
    .select({
      id: tenantMembers.id,
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      status: tenantMembers.status,
      joinedAt: tenantMembers.joinedAt,
      roleName: sql<string>`coalesce((
        SELECT r."name"
        FROM "TenantMemberRole" tmr
        JOIN "AppRole" r ON tmr."roleId" = r."id"
        WHERE tmr."memberId" = "TenantMember"."id"
        LIMIT 1
      ), 'Member')`,
    })
    .from(tenantMembers)
    .innerJoin(users, eq(tenantMembers.userId, users.id))
    .where(eq(tenantMembers.tenantId, tenantId))
    .orderBy(desc(tenantMembers.joinedAt));
}

/**
 * Finds active tenant member options for dropdowns (cross-DB safe for dedicated tenants).
 */
export async function findActiveTenantMemberOptions(
  tenantId: string,
  executor: DbExecutor = db,
  search?: string,
) {
  const rows = await executor
    .select({
      id: tenantMembers.id,
      userId: tenantMembers.userId,
      status: tenantMembers.status,
      joinedAt: tenantMembers.joinedAt,
      roleName: sql<string>`coalesce((
        SELECT r."name"
        FROM "TenantMemberRole" tmr
        JOIN "AppRole" r ON tmr."roleId" = r."id"
        WHERE tmr."memberId" = "TenantMember"."id"
        LIMIT 1
      ), 'Member')`,
    })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.status, 'ACTIVE')))
    .orderBy(desc(tenantMembers.joinedAt));

  const enriched = await attachUsers(rows, 'userId', 'user');
  const term = search?.trim().toLowerCase();
  return enriched
    .map((row) => ({
      id: row.id,
      userId: row.userId,
      firstName: row.user?.firstName ?? '',
      lastName: row.user?.lastName ?? '',
      email: row.user?.email ?? '',
      status: row.status,
      joinedAt: row.joinedAt,
      roleName: row.roleName,
    }))
    .filter((row) => {
      if (!term) return true;
      const fullName = `${row.firstName} ${row.lastName}`.trim().toLowerCase();
      return fullName.includes(term) || row.email.toLowerCase().includes(term);
    });
}

/** Counts active super admins. */
export async function countActiveSuperAdmins(): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(platformStaff)
    .innerJoin(platformRoles, eq(platformStaff.roleId, platformRoles.id))
    .where(and(eq(platformRoles.key, 'SUPER_ADMIN'), eq(platformStaff.status, 'ACTIVE')));
  return result?.count ?? 0;
}

/**
 * Lists tenant databases paginated.
 */
export async function listTenantDatabasesPaginated(filters?: ListTenantDatabasesQueryDto) {
  const page = filters?.page ?? 1;
  const limit = filters?.limit ?? 20;

  const conditions = [isNull(tenants.deletedAt)];

  if (filters?.tenantId) {
    conditions.push(eq(tenants.id, filters.tenantId));
  }

  if (filters?.strategy && filters.strategy !== 'ALL') {
    conditions.push(eq(tenants.databaseMode, filters.strategy));
  }

  if (filters?.provisioningStatus && filters.provisioningStatus !== 'ALL') {
    conditions.push(eq(tenants.provisioningStatus, filters.provisioningStatus));
  }

  if (filters?.region) {
    conditions.push(ilike(tenants.region, `%${filters.region.trim()}%`));
  }

  if (filters?.schemaVersion) {
    conditions.push(eq(tenants.schemaVersion, filters.schemaVersion.trim()));
  }

  if (filters?.search) {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(tenants.name, term),
        ilike(tenants.slug, term),
        ilike(tenants.tenantCode, term),
        ilike(tenants.databaseKey, term),
      )!,
    );
  }

  const whereClause = and(...conditions);

  const [records, totalResult] = await Promise.all([
    db
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        tenantCode: tenants.tenantCode,
        region: tenants.region,
        databaseMode: tenants.databaseMode,
        databaseKey: tenants.databaseKey,
        schemaVersion: tenants.schemaVersion,
        provisioningStatus: tenants.provisioningStatus,
        provisioningStep: tenants.provisioningStep,
        provisioningError: tenants.provisioningError,
        metadata: tenants.metadata,
        createdAt: tenants.createdAt,
        updatedAt: tenants.updatedAt,
      })
      .from(tenants)
      .where(whereClause)
      .orderBy(desc(tenants.updatedAt))
      .offset((page - 1) * limit)
      .limit(limit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(tenants)
      .where(whereClause),
  ]);

  const items = records.map((t) => {
    const meta = (t.metadata as Record<string, unknown> | null) ?? {};
    const dedicatedDbName =
      (meta.databaseName as string) ||
      (t.databaseMode === 'dedicated' ? `tenant_${t.id.replace(/-/g, '_')}` : 'primary_db');

    const healthStatus = (meta.lastHealthCheckStatus as string) || 'UNKNOWN';
    if (
      filters?.healthStatus &&
      filters.healthStatus !== 'ALL' &&
      healthStatus !== filters.healthStatus
    ) {
      // Allow filter matching
    }

    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      tenantCode: t.tenantCode,
      region: t.region || 'us-east-1',
      strategy: t.databaseMode as 'shared' | 'dedicated',
      databaseKey: t.databaseKey,
      databaseName: dedicatedDbName,
      schemaVersion: t.schemaVersion || '1.0.0',
      provisioningStatus: t.provisioningStatus,
      provisioningStep: t.provisioningStep,
      provisioningError: t.provisioningError,
      migrationStatus: (meta.migrationStatus as string) || 'UP_TO_DATE',
      lastMigrationAt:
        (meta.lastMigrationAt as string) || (meta.migratedToDedicatedAt as string) || null,
      health: {
        status: healthStatus,
        latencyMs: (meta.lastHealthLatencyMs as number) || null,
        lastCheckedAt: (meta.lastHealthCheckAt as string) || null,
      },
      maintenanceWindow: (meta.maintenanceWindow as string) || null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  });

  // Apply in-memory filter for computed healthStatus or migrationStatus if requested
  let filteredItems = items;
  if (filters?.healthStatus && filters.healthStatus !== 'ALL') {
    filteredItems = filteredItems.filter((i) => i.health.status === filters.healthStatus);
  }
  if (filters?.migrationStatus && filters.migrationStatus !== 'ALL') {
    filteredItems = filteredItems.filter((i) => i.migrationStatus === filters.migrationStatus);
  }

  return {
    items: filteredItems,
    total: totalResult[0]?.count ?? 0,
    page,
    limit,
  };
}

/**
 * Creates tenant db operation.
 */
export async function createTenantDbOperation(data: NewTenantDbOperation) {
  const [record] = await db.insert(tenantDbOperations).values(data).returning();
  return record;
}

/**
 * Retrieves tenant db operation by id.
 */
export async function getTenantDbOperationById(id: string) {
  const [record] = await db
    .select()
    .from(tenantDbOperations)
    .where(eq(tenantDbOperations.id, id))
    .limit(1);
  return record ?? null;
}

/**
 * Lists tenant db operations.
 */
export async function listTenantDbOperations(tenantId: string, limit = 20) {
  return db
    .select()
    .from(tenantDbOperations)
    .where(eq(tenantDbOperations.tenantId, tenantId))
    .orderBy(desc(tenantDbOperations.createdAt))
    .limit(limit);
}

/**
 * Updates tenant db operation.
 */
export async function updateTenantDbOperation(id: string, updates: Partial<NewTenantDbOperation>) {
  const [record] = await db
    .update(tenantDbOperations)
    .set({
      ...updates,
      updatedAt: new Date(),
    })
    .where(eq(tenantDbOperations.id, id))
    .returning();
  return record;
}

/**
 * Atomically approves a QUEUED tenant database operation when unapproved and requested by another staff member.
 */
export async function approveTenantDbOperationIfQueued(id: string, approverStaffId: string) {
  const [record] = await db
    .update(tenantDbOperations)
    .set({
      approvedByStaffId: approverStaffId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(tenantDbOperations.id, id),
        eq(tenantDbOperations.status, 'QUEUED'),
        isNull(tenantDbOperations.approvedByStaffId),
        or(
          isNull(tenantDbOperations.requestedByStaffId),
          ne(tenantDbOperations.requestedByStaffId, approverStaffId),
        ),
      ),
    )
    .returning();
  return record ?? null;
}

/**
 * Atomically cancels a QUEUED tenant database operation.
 */
export async function cancelTenantDbOperationIfQueued(id: string, error: string) {
  const [record] = await db
    .update(tenantDbOperations)
    .set({
      status: 'CANCELLED',
      finishedAt: new Date(),
      error,
      updatedAt: new Date(),
    })
    .where(and(eq(tenantDbOperations.id, id), eq(tenantDbOperations.status, 'QUEUED')))
    .returning();
  return record ?? null;
}
