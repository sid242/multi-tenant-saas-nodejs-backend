import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  appModules,
  departments,
  plans,
  policies,
  rolePolicies,
  roles,
  shifts,
  subscriptionEvents,
  subscriptions,
  tenantMemberRoles,
  tenantMembers,
  tenantModules,
  tenants,
  tenantSettings,
  tenantSlugHistory,
  userGroupMembers,
  userGroups,
  users,
  type NewTenant,
  type NewTenantMember,
  type PublicTenant,
  type Tenant,
  type TenantMember,
  type TenantSlugHistoryRecord,
} from '@/db/schema';
import {
  assertTenantScope,
  currentTenantCtx,
  primaryDbHandle,
  tenantDb,
} from '@/db/tenancy/context';
import { attachUsers } from '@/lib/attach-users';
import { cache } from '@/lib/cache';
import { memberActionColumns } from '@/modules/access/members/members.guard';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';
import * as rbacRepo from '@/modules/access/rbac/rbac.repository';
import * as rbacService from '@/modules/access/rbac/rbac.service';

import type { ListMembersQueryDto } from './tenants.dto';

/**
 * Creates tenant.
 */
export async function createTenant(data: NewTenant, executor?: DbExecutor): Promise<Tenant> {
  const exec = executor ?? primaryDbHandle();
  const [record] = await exec.insert(tenants).values(data).returning();
  return record!;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type MemberOrgLabelShape = {
  primaryDepartmentId: string | null;
  shiftId: string | null;
  managerMemberId: string | null;
};

async function resolveMemberOrgLabels<T extends MemberOrgLabelShape>(
  exec: DbExecutor,
  tenantId: string,
  rows: T[],
): Promise<
  Array<
    T & {
      primaryDepartmentName: string | null;
      shiftName: string | null;
      managerMemberName: string | null;
    }
  >
> {
  if (rows.length === 0) return [];
  const deptIds = Array.from(
    new Set(rows.map((r) => r.primaryDepartmentId).filter((v): v is string => Boolean(v))),
  );
  const shiftIds = Array.from(
    new Set(rows.map((r) => r.shiftId).filter((v): v is string => Boolean(v))),
  );
  const managerIds = Array.from(
    new Set(rows.map((r) => r.managerMemberId).filter((v): v is string => Boolean(v))),
  );

  const [deptRows, shiftRows, managerRows] = await Promise.all([
    deptIds.length
      ? exec
          .select({ id: departments.id, name: departments.name })
          .from(departments)
          .where(and(eq(departments.tenantId, tenantId), inArray(departments.id, deptIds)))
      : Promise.resolve([]),
    shiftIds.length
      ? exec
          .select({ id: shifts.id, name: shifts.name })
          .from(shifts)
          .where(and(eq(shifts.tenantId, tenantId), inArray(shifts.id, shiftIds)))
      : Promise.resolve([]),
    managerIds.length
      ? exec
          .select({ id: tenantMembers.id, userId: tenantMembers.userId })
          .from(tenantMembers)
          .where(and(eq(tenantMembers.tenantId, tenantId), inArray(tenantMembers.id, managerIds)))
      : Promise.resolve([]),
  ]);

  const deptById = new Map(deptRows.map((d) => [d.id, d.name]));
  const shiftById = new Map(shiftRows.map((s) => [s.id, s.name]));
  const managersWithUser = managerRows.length
    ? await attachUsers(managerRows, 'userId', 'user')
    : [];
  const managerNameById = new Map(
    managersWithUser.map((m) => [
      m.id,
      [m.user?.firstName, m.user?.lastName].filter(Boolean).join(' ') || m.user?.email || null,
    ]),
  );

  return rows.map((row) => ({
    ...row,
    primaryDepartmentName: row.primaryDepartmentId
      ? (deptById.get(row.primaryDepartmentId) ?? null)
      : null,
    shiftName: row.shiftId ? (shiftById.get(row.shiftId) ?? null) : null,
    managerMemberName: row.managerMemberId
      ? (managerNameById.get(row.managerMemberId) ?? null)
      : null,
  }));
}

/**
 * Finds tenant by id.
 */
export async function findTenantById(id: string): Promise<Tenant | null> {
  if (!id || !UUID_REGEX.test(id)) return null;
  const [record] = await primaryDbHandle()
    .select()
    .from(tenants)
    .where(eq(tenants.id, id))
    .limit(1);
  return record ?? null;
}

/**
 * Finds tenant by slug.
 */
export async function findTenantBySlug(slug: string): Promise<Tenant | null> {
  const [record] = await primaryDbHandle()
    .select()
    .from(tenants)
    .where(eq(tenants.slug, slug.toLowerCase()))
    .limit(1);
  return record ?? null;
}

/**
 * Updates tenant.
 */
export async function updateTenant(
  id: string,
  data: Partial<NewTenant>,
  executor?: DbExecutor,
): Promise<Tenant | null> {
  const exec = executor ?? primaryDbHandle();
  const [record] = await exec.update(tenants).set(data).where(eq(tenants.id, id)).returning();
  const keysToClear = [`apikey:tenant:${id}`, `tenant:ctx:${id.toLowerCase()}`];
  if (record?.slug) {
    keysToClear.push(`tenant:ctx:${record.slug.toLowerCase()}`);
  }
  await cache.del(...keysToClear);
  return record ?? null;
}

/**
 * Counts active (non-deleted) tenants where the user holds the OWNER role.
 */
export async function countUserOwnedTenants(userId: string): Promise<number> {
  const [row] = await primaryDbHandle()
    .select({ count: sql<number>`count(distinct ${tenants.id})::int` })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
    .innerJoin(tenantMemberRoles, eq(tenantMemberRoles.memberId, tenantMembers.id))
    .innerJoin(roles, eq(tenantMemberRoles.roleId, roles.id))
    .where(
      and(
        eq(tenantMembers.userId, userId),
        eq(tenantMembers.status, 'ACTIVE'),
        eq(roles.name, 'OWNER'),
        isNull(tenants.deletedAt),
      ),
    );

  return Number(row?.count ?? 0);
}

/**
 * Finds user tenants.
 */
export async function findUserTenants(userId: string): Promise<PublicTenant[]> {
  const rows = await primaryDbHandle()
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      status: tenants.status,
      plan: tenants.plan,
      createdAt: tenants.createdAt,
    })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
    .where(and(eq(tenantMembers.userId, userId), eq(tenantMembers.status, 'ACTIVE')))
    .orderBy(desc(tenants.createdAt));

  return rows as PublicTenant[];
}
/** Finds all active tenants. */
export async function findAllActiveTenants(): Promise<PublicTenant[]> {
  const rows = await primaryDbHandle()
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      status: tenants.status,
      plan: tenants.plan,
      createdAt: tenants.createdAt,
    })
    .from(tenants)
    .where(isNull(tenants.deletedAt))
    .orderBy(desc(tenants.createdAt));

  return rows as PublicTenant[];
}

/**
 * Adds tenant member.
 */
export async function addTenantMember(
  data: {
    tenantId: string;
    userId: string;
    status?: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
    memberCode?: string | null;
    phone?: string | null;
    jobTitle?: string | null;
    department?: string | null;
    primaryDepartmentId?: string | null;
    shiftId?: string | null;
    invitedAt?: Date | null;
  },
  executor?: DbExecutor,
): Promise<TenantMember> {
  assertTenantScope(data.tenantId);
  const exec = executor ?? tenantDb();
  const [record] = await exec
    .insert(tenantMembers)
    .values({
      tenantId: data.tenantId,
      userId: data.userId,
      status: data.status ?? 'ACTIVE',
      memberCode: data.memberCode ?? null,
      phone: data.phone ?? null,
      jobTitle: data.jobTitle ?? null,
      department: data.department ?? null,
      primaryDepartmentId: data.primaryDepartmentId ?? null,
      shiftId: data.shiftId ?? null,
      invitedAt: data.invitedAt ?? null,
    })
    .returning();
  return record!;
}

/**
 * Finds tenant member.
 */
export async function findTenantMember(
  tenantId: string,
  userId: string,
): Promise<TenantMember | null> {
  assertTenantScope(tenantId);
  const [record] = await tenantDb()
    .select()
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
    .limit(1);
  return record ?? null;
}

/**
 * Finds tenant member by id.
 */
export async function findTenantMemberById(memberId: string): Promise<TenantMember | null> {
  const exec = currentTenantCtx()?.tenantId ? tenantDb() : primaryDbHandle();
  const [record] = await exec
    .select()
    .from(tenantMembers)
    .where(eq(tenantMembers.id, memberId))
    .limit(1);
  return record ?? null;
}

/**
 * Finds tenant members paginated.
 */
export async function findTenantMembersPaginated(tenantId: string, filters: ListMembersQueryDto) {
  assertTenantScope(tenantId);
  const exec = tenantDb();
  const columns = getTableColumns(tenantMembers);
  const policyWhere = await resourcePolicyWhere(tenantId, 'members', columns);
  const actionFlags = await memberActionColumns(tenantId);
  const conditions = [eq(tenantMembers.tenantId, tenantId)];
  if (policyWhere) conditions.push(policyWhere);

  if (filters?.status === 'REMOVED') {
    conditions.push(isNotNull(tenantMembers.deletedAt));
  } else if (filters?.status === 'ALL') {
    // No status or deletedAt filter applied
  } else {
    conditions.push(isNull(tenantMembers.deletedAt));
    if (filters?.status) {
      conditions.push(eq(tenantMembers.status, filters.status));
    }
  }

  if (filters?.department) {
    conditions.push(eq(tenantMembers.department, filters.department));
  }

  const searchKeyword = (filters?.search || filters?.q)?.trim();
  if (searchKeyword) {
    const searchPattern = `%${searchKeyword.toLowerCase()}%`;
    // Find matching user IDs from primary DB for search
    const matchingUsers = await primaryDbHandle()
      .select({ id: users.id })
      .from(users)
      .where(
        or(
          ilike(users.firstName, searchPattern),
          ilike(users.lastName, searchPattern),
          ilike(users.email, searchPattern),
        ),
      );
    const matchedUserIds = matchingUsers.map((u) => u.id);

    const searchConditions = [
      ilike(tenantMembers.phone, searchPattern),
      ilike(tenantMembers.memberCode, searchPattern),
    ];
    if (matchedUserIds.length > 0) {
      searchConditions.push(inArray(tenantMembers.userId, matchedUserIds));
    }

    conditions.push(or(...searchConditions)!);
  }

  const whereClause = and(...conditions);

  // Sorting
  const sortOrder = filters?.sortOrder === 'asc' ? asc : desc;
  let orderColumn;
  switch (filters?.sortBy) {
    case 'invitedAt':
      orderColumn = sortOrder(tenantMembers.invitedAt);
      break;
    case 'lastLoginAt':
      orderColumn = sortOrder(tenantMembers.lastLoginAt);
      break;
    case 'status':
      orderColumn = sortOrder(tenantMembers.status);
      break;
    case 'department':
      orderColumn = sortOrder(tenantMembers.department);
      break;
    case 'joinedAt':
    default:
      orderColumn = sortOrder(tenantMembers.joinedAt);
      break;
  }

  const [rawItems, totalResult] = await Promise.all([
    exec
      .select({
        id: tenantMembers.id,
        userId: tenantMembers.userId,
        status: tenantMembers.status,
        memberCode: tenantMembers.memberCode,
        phone: tenantMembers.phone,
        jobTitle: tenantMembers.jobTitle,
        department: tenantMembers.department,
        primaryDepartmentId: tenantMembers.primaryDepartmentId,
        shiftId: tenantMembers.shiftId,
        location: tenantMembers.location,
        employmentType: tenantMembers.employmentType,
        workEmail: tenantMembers.workEmail,
        avatarUrl: tenantMembers.avatarUrl,
        managerMemberId: tenantMembers.managerMemberId,
        startDate: tenantMembers.startDate,
        endDate: tenantMembers.endDate,
        offboardedAt: tenantMembers.offboardedAt,
        canUpdate: actionFlags.canUpdate,
        canDelete: actionFlags.canDelete,
        canAssignRole: actionFlags.canAssignRole,
        role: sql<string>`coalesce((
          SELECT UPPER(r."name")
          FROM "TenantMemberRole" tmr
          JOIN "AppRole" r ON tmr."roleId" = r."id"
          WHERE tmr."memberId" = "TenantMember"."id"
            AND (tmr."validFrom" IS NULL OR tmr."validFrom" <= NOW())
            AND (tmr."validTo" IS NULL OR tmr."validTo" > NOW())
          ORDER BY CASE UPPER(r."name")
            WHEN 'OWNER' THEN 1
            WHEN 'ADMIN' THEN 2
            WHEN 'MEMBER' THEN 3
            ELSE 4
          END
          LIMIT 1
        ), 'MEMBER')`,
        roleId: sql<string | null>`(
          SELECT tmr."roleId"::text
          FROM "TenantMemberRole" tmr
          JOIN "AppRole" r ON tmr."roleId" = r."id"
          WHERE tmr."memberId" = "TenantMember"."id"
            AND (tmr."validFrom" IS NULL OR tmr."validFrom" <= NOW())
            AND (tmr."validTo" IS NULL OR tmr."validTo" > NOW())
          ORDER BY CASE UPPER(r."name")
            WHEN 'OWNER' THEN 1
            WHEN 'ADMIN' THEN 2
            WHEN 'MEMBER' THEN 3
            ELSE 4
          END
          LIMIT 1
        )`,
        joinedAt: tenantMembers.joinedAt,
        invitedAt: tenantMembers.invitedAt,
        lastLoginAt: tenantMembers.lastLoginAt,
        deletedAt: tenantMembers.deletedAt,
      })
      .from(tenantMembers)
      .where(whereClause)
      .orderBy(orderColumn)
      .offset((filters.page - 1) * filters.limit)
      .limit(filters.limit),
    exec
      .select({ count: sql<number>`count(*)::int` })
      .from(tenantMembers)
      .where(whereClause),
  ]);

  // Enrich with user profile data and org labels without cross-DB SQL join
  const enriched = await attachUsers(rawItems, 'userId', 'user');

  const items = await resolveMemberOrgLabels(
    exec,
    tenantId,
    enriched.map((r) => ({
      id: r.id,
      userId: r.userId,
      firstName: r.user?.firstName ?? '',
      lastName: r.user?.lastName ?? '',
      name: [r.user?.firstName, r.user?.lastName].filter(Boolean).join(' ') || '',
      email: r.user?.email ?? '',
      status: r.status,
      memberCode: r.memberCode,
      phone: r.phone,
      jobTitle: r.jobTitle,
      department: r.department,
      primaryDepartmentId: r.primaryDepartmentId,
      shiftId: r.shiftId,
      location: r.location,
      employmentType: r.employmentType,
      workEmail: r.workEmail,
      avatarUrl: r.avatarUrl,
      managerMemberId: r.managerMemberId,
      startDate: r.startDate,
      endDate: r.endDate,
      offboardedAt: r.offboardedAt,
      canUpdate: r.canUpdate,
      canDelete: r.canDelete,
      canAssignRole: r.canAssignRole,
      role: r.role,
      roleId: r.roleId,
      joinedAt: r.joinedAt,
      invitedAt: r.invitedAt,
      lastLoginAt: r.lastLoginAt,
      deletedAt: r.deletedAt,
    })),
  );

  return {
    items,
    total: totalResult[0]?.count ?? 0,
    page: filters.page,
    limit: filters.limit,
  };
}

/**
 * Finds tenant member detail.
 */
export async function findTenantMemberDetail(tenantId: string, memberId: string) {
  assertTenantScope(tenantId);
  const exec = tenantDb();
  const columns = getTableColumns(tenantMembers);
  const policyWhere = await resourcePolicyWhere(tenantId, 'members', columns);
  const actionFlags = await memberActionColumns(tenantId);
  const [member] = await exec
    .select({
      id: tenantMembers.id,
      tenantId: tenantMembers.tenantId,
      userId: tenantMembers.userId,
      status: tenantMembers.status,
      memberCode: tenantMembers.memberCode,
      phone: tenantMembers.phone,
      jobTitle: tenantMembers.jobTitle,
      department: tenantMembers.department,
      primaryDepartmentId: tenantMembers.primaryDepartmentId,
      shiftId: tenantMembers.shiftId,
      managerMemberId: tenantMembers.managerMemberId,
      location: tenantMembers.location,
      employmentType: tenantMembers.employmentType,
      startDate: tenantMembers.startDate,
      endDate: tenantMembers.endDate,
      workEmail: tenantMembers.workEmail,
      avatarUrl: tenantMembers.avatarUrl,
      offboardedAt: tenantMembers.offboardedAt,
      offboardedByMemberId: tenantMembers.offboardedByMemberId,
      reassignedToMemberId: tenantMembers.reassignedToMemberId,
      invitedAt: tenantMembers.invitedAt,
      joinedAt: tenantMembers.joinedAt,
      lastLoginAt: tenantMembers.lastLoginAt,
      deletedAt: tenantMembers.deletedAt,
      createdAt: tenantMembers.createdAt,
      canUpdate: actionFlags.canUpdate,
      canDelete: actionFlags.canDelete,
      canAssignRole: actionFlags.canAssignRole,
    })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId), policyWhere))
    .limit(1);

  if (!member) return null;

  // Enrich user data from primary DB
  const [userData] = await primaryDbHandle()
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      phoneNumber: users.phoneNumber,
      status: users.status,
    })
    .from(users)
    .where(eq(users.id, member.userId))
    .limit(1);

  // Direct roles (active temporal grants only)
  const now = sql`now()`;
  const assignedRoles = await exec
    .select({
      id: roles.id,
      name: roles.name,
      description: roles.description,
      validFrom: tenantMemberRoles.validFrom,
      validTo: tenantMemberRoles.validTo,
      grantedByMemberId: tenantMemberRoles.grantedByMemberId,
      createdAt: tenantMemberRoles.createdAt,
    })
    .from(tenantMemberRoles)
    .innerJoin(roles, eq(tenantMemberRoles.roleId, roles.id))
    .where(
      and(
        eq(tenantMemberRoles.memberId, member.id),
        or(isNull(tenantMemberRoles.validFrom), lte(tenantMemberRoles.validFrom, now)),
        or(isNull(tenantMemberRoles.validTo), gt(tenantMemberRoles.validTo, now)),
      ),
    );

  // Tenant user groups
  const groups = await exec
    .select({
      id: userGroups.id,
      name: userGroups.name,
      slug: userGroups.slug,
    })
    .from(userGroupMembers)
    .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
    .where(
      and(
        eq(userGroupMembers.userId, member.userId),
        eq(userGroups.tenantId, tenantId),
        isNull(userGroups.archivedAt),
      ),
    );

  const [memberWithLabels] = await resolveMemberOrgLabels(exec, tenantId, [member]);

  return {
    ...(memberWithLabels ?? {
      ...member,
      primaryDepartmentName: null,
      shiftName: null,
      managerMemberName: null,
    }),
    user: userData
      ? {
          ...userData,
          name: [userData.firstName, userData.lastName].filter(Boolean).join(' ') || '',
        }
      : {
          id: member.userId,
          firstName: '',
          lastName: '',
          name: '',
          email: '',
          phoneNumber: null,
          status: 'INACTIVE',
        },
    roles: assignedRoles,
    groups,
  };
}

/**
 * Updates tenant member metadata.
 */
export async function updateTenantMemberMetadata(
  tenantId: string,
  memberId: string,
  data: Partial<NewTenantMember>,
): Promise<TenantMember | null> {
  assertTenantScope(tenantId);
  const policyWhere = await resourcePolicyWhere(
    tenantId,
    'members',
    getTableColumns(tenantMembers),
  );
  const [updated] = await tenantDb()
    .update(tenantMembers)
    .set({
      ...data,
      updatedAt: new Date(),
    })
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId), policyWhere))
    .returning();
  return updated ?? null;
}

/**
 * Handles soft delete tenant member.
 */
export async function softDeleteTenantMember(tenantId: string, memberId: string): Promise<boolean> {
  assertTenantScope(tenantId);
  const policyWhere = await resourcePolicyWhere(
    tenantId,
    'members',
    getTableColumns(tenantMembers),
  );
  const [updated] = await tenantDb()
    .update(tenantMembers)
    .set({
      status: 'SUSPENDED',
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId), policyWhere))
    .returning();
  return !!updated;
}

/**
 * Finds tenant members.
 */
export async function findTenantMembers(tenantId: string): Promise<
  Array<{
    id: string;
    userId: string;
    firstName: string;
    lastName: string;
    name: string;
    email: string;
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
    memberCode: string | null;
    phone: string | null;
    jobTitle: string | null;
    department: string | null;
    primaryDepartmentId: string | null;
    primaryDepartmentName: string | null;
    shiftId: string | null;
    shiftName: string | null;
    location: string | null;
    employmentType: string | null;
    workEmail: string | null;
    avatarUrl: string | null;
    managerMemberId: string | null;
    managerMemberName: string | null;
    startDate: Date | null;
    endDate: Date | null;
    offboardedAt: Date | null;
    canUpdate: boolean;
    canDelete: boolean;
    canAssignRole: boolean;
    role: string;
    joinedAt: Date;
    invitedAt: Date | null;
    lastLoginAt: Date | null;
  }>
> {
  assertTenantScope(tenantId);
  const columns = getTableColumns(tenantMembers);
  const policyWhere = await resourcePolicyWhere(tenantId, 'members', columns);
  const actionFlags = await memberActionColumns(tenantId);
  const rawMembers = await tenantDb()
    .select({
      id: tenantMembers.id,
      userId: tenantMembers.userId,
      status: tenantMembers.status,
      memberCode: tenantMembers.memberCode,
      phone: tenantMembers.phone,
      jobTitle: tenantMembers.jobTitle,
      department: tenantMembers.department,
      primaryDepartmentId: tenantMembers.primaryDepartmentId,
      shiftId: tenantMembers.shiftId,
      location: tenantMembers.location,
      employmentType: tenantMembers.employmentType,
      workEmail: tenantMembers.workEmail,
      avatarUrl: tenantMembers.avatarUrl,
      managerMemberId: tenantMembers.managerMemberId,
      startDate: tenantMembers.startDate,
      endDate: tenantMembers.endDate,
      offboardedAt: tenantMembers.offboardedAt,
      canUpdate: actionFlags.canUpdate,
      canDelete: actionFlags.canDelete,
      canAssignRole: actionFlags.canAssignRole,
      role: sql<string>`coalesce((
        SELECT UPPER(r."name")
        FROM "TenantMemberRole" tmr
        JOIN "AppRole" r ON tmr."roleId" = r."id"
        WHERE tmr."memberId" = "TenantMember"."id"
          AND (tmr."validFrom" IS NULL OR tmr."validFrom" <= NOW())
          AND (tmr."validTo" IS NULL OR tmr."validTo" > NOW())
        ORDER BY CASE UPPER(r."name")
          WHEN 'OWNER' THEN 1
          WHEN 'ADMIN' THEN 2
          WHEN 'MEMBER' THEN 3
          ELSE 4
        END
        LIMIT 1
      ), 'MEMBER')`,
      joinedAt: tenantMembers.joinedAt,
      invitedAt: tenantMembers.invitedAt,
      lastLoginAt: tenantMembers.lastLoginAt,
    })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), policyWhere))
    .orderBy(desc(tenantMembers.joinedAt));

  const enriched = await attachUsers(rawMembers, 'userId', 'user');

  return resolveMemberOrgLabels(
    tenantDb(),
    tenantId,
    enriched.map((r) => ({
      id: r.id,
      userId: r.userId,
      firstName: r.user?.firstName ?? '',
      lastName: r.user?.lastName ?? '',
      name: [r.user?.firstName, r.user?.lastName].filter(Boolean).join(' ') || '',
      email: r.user?.email ?? '',
      status: r.status,
      memberCode: r.memberCode,
      phone: r.phone,
      jobTitle: r.jobTitle,
      department: r.department,
      primaryDepartmentId: r.primaryDepartmentId,
      shiftId: r.shiftId,
      location: r.location,
      employmentType: r.employmentType,
      workEmail: r.workEmail,
      avatarUrl: r.avatarUrl,
      managerMemberId: r.managerMemberId,
      startDate: r.startDate,
      endDate: r.endDate,
      offboardedAt: r.offboardedAt,
      canUpdate: r.canUpdate,
      canDelete: r.canDelete,
      canAssignRole: r.canAssignRole,
      role: r.role,
      joinedAt: r.joinedAt,
      invitedAt: r.invitedAt,
      lastLoginAt: r.lastLoginAt,
    })),
  );
}

/**
 * Removes tenant member.
 */
export async function removeTenantMember(tenantId: string, memberId: string): Promise<boolean> {
  assertTenantScope(tenantId);
  const policyWhere = await resourcePolicyWhere(
    tenantId,
    'members',
    getTableColumns(tenantMembers),
  );
  const [deleted] = await tenantDb()
    .delete(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId), policyWhere))
    .returning();
  return !!deleted;
}

/**
 * Updates tenant member status.
 */
export async function updateTenantMemberStatus(
  tenantId: string,
  memberId: string,
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED',
): Promise<TenantMember | null> {
  assertTenantScope(tenantId);
  const policyWhere = await resourcePolicyWhere(
    tenantId,
    'members',
    getTableColumns(tenantMembers),
  );
  const [record] = await tenantDb()
    .update(tenantMembers)
    .set({ status })
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId), policyWhere))
    .returning();
  return record ?? null;
}

/**
 * Finds memberships by user id.
 */
export async function findMembershipsByUserId(userId: string): Promise<TenantMember[]> {
  return primaryDbHandle().select().from(tenantMembers).where(eq(tenantMembers.userId, userId));
}

/**
 * Finds member by email.
 */
export async function findMemberByEmail(
  tenantId: string,
  email: string,
): Promise<TenantMember | null> {
  assertTenantScope(tenantId);
  const policyWhere = await resourcePolicyWhere(
    tenantId,
    'members',
    getTableColumns(tenantMembers),
  );
  // Find matching user from primary cluster
  const [user] = await primaryDbHandle()
    .select({ id: users.id })
    .from(users)
    .where(ilike(users.email, email.trim().toLowerCase()))
    .limit(1);

  if (!user) return null;

  const [record] = await tenantDb()
    .select()
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.userId, user.id),
        isNull(tenantMembers.deletedAt),
        policyWhere,
      ),
    )
    .limit(1);

  return (record as TenantMember) ?? null;
}

/**
 * Provisions tenant transaction.
 */
export async function provisionTenantTransaction(data: {
  creatorUserId: string;
  name: string;
  slug: string;
  planKey: string;
}): Promise<Tenant> {
  return primaryDbHandle().transaction(async (tx) => {
    // 1. Create tenant record
    const [tenant] = await tx
      .insert(tenants)
      .values({
        name: data.name,
        slug: data.slug,
        plan: data.planKey,
        status: 'ACTIVE',
      })
      .returning();

    if (!tenant) throw new Error('Failed to create tenant organization');

    // Provision canonical TenantSetting alongside Tenant for rolling compatibility
    await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenant.id}, true)`);
    await tx
      .insert(tenantSettings)
      .values({
        tenantId: tenant.id,
        timezone: tenant.timezone,
        locale: tenant.locale,
        currency: tenant.currency,
        country: tenant.country ?? 'US',
        legalName: tenant.legalName ?? null,
        supportEmail: tenant.supportEmail ?? null,
      })
      .onConflictDoNothing();

    // 2. Add creator as initial active member
    const [member] = await tx
      .insert(tenantMembers)
      .values({
        tenantId: tenant.id,
        userId: data.creatorUserId,
        status: 'ACTIVE',
      })
      .returning();

    if (!member) throw new Error('Failed to assign initial tenant member');

    // 3. Resolve OWNER system role
    let systemRoles = await rbacRepo.findRolesByTenant(null);
    let ownerRole = systemRoles?.find((r) => r?.name === rbacService.SYSTEM_ROLES.OWNER);
    if (
      !ownerRole ||
      ['ADMIN', 'MEMBER', 'VIEWER'].some(
        (key) =>
          !systemRoles.some(
            (role) =>
              role.isSystem &&
              role.tenantId === null &&
              role.scope === 'TENANT' &&
              role.code === key &&
              role.isActive,
          ),
      )
    ) {
      await rbacService.seedDefaultRbac();
      const refreshed = await rbacRepo.findRolesByTenant(null);
      systemRoles = refreshed;
      ownerRole = refreshed?.find((r) => r?.name === rbacService.SYSTEM_ROLES.OWNER);
    }
    if (ownerRole) {
      await tx
        .insert(tenantMemberRoles)
        .values({
          memberId: member.id,
          roleId: ownerRole.id,
          tenantId: tenant.id,
        })
        .onConflictDoNothing();
    }

    // Baseline policies retain RBAC as the upper bound. Workspace administrators can
    // replace these with narrower record-scoped policies after provisioning.
    for (const key of ['ADMIN', 'MEMBER', 'VIEWER'] as const) {
      const role = systemRoles.find(
        (candidate) =>
          candidate.isSystem &&
          candidate.tenantId === null &&
          candidate.scope === 'TENANT' &&
          candidate.code === key &&
          candidate.isActive,
      );
      if (!role) throw new Error(`Missing active system role: ${key}`);
      const [policy] = await tx
        .insert(policies)
        .values({
          tenantId: tenant.id,
          name: `Default ${key} access`,
          description:
            'Allows operations already granted by the role; replace with scoped policies as needed.',
          resource: '*',
          action: '*',
          effect: 'allow',
          conditions: { always: true },
          priority: 0,
          createdBy: data.creatorUserId,
          updatedBy: data.creatorUserId,
          createdByMemberId: member.id,
          updatedByMemberId: member.id,
        })
        .returning();
      if (!policy) throw new Error(`Failed to create default policy for ${key}`);
      await tx
        .insert(rolePolicies)
        .values({ tenantId: tenant.id, roleId: role.id, policyId: policy.id });
    }

    // 4. Provision default tenant modules
    const allModules = await tx
      .select({ id: appModules.id })
      .from(appModules)
      .where(eq(appModules.isSystem, true));
    if (allModules?.length > 0) {
      await tx
        .insert(tenantModules)
        .values(
          allModules.map((m) => ({
            tenantId: tenant.id,
            moduleId: m.id,
            isEnabled: true,
          })),
        )
        .onConflictDoNothing();
    }

    // 5. Look up plan and assign initial trialing subscription
    const [planRecord] = await tx
      .select()
      .from(plans)
      .where(eq(plans.key, data.planKey.toUpperCase()))
      .limit(1);

    if (planRecord) {
      const trialDays = planRecord.trialDays ?? 14;
      const trialEndsAt = new Date(Date.now() + trialDays * 24 * 3600 * 1000);

      const [sub] = await tx
        .insert(subscriptions)
        .values({
          tenantId: tenant.id,
          planId: planRecord.id,
          status: 'TRIALING',
          trialEndsAt,
          currentPeriodStart: new Date(),
          currentPeriodEnd: trialEndsAt,
          provider: 'manual',
        })
        .returning();

      if (sub) {
        await tx.insert(subscriptionEvents).values({
          subscriptionId: sub.id,
          tenantId: tenant.id,
          type: 'TRIAL_STARTED',
          fromPlanId: null,
          toPlanId: planRecord.id,
          actorType: 'USER',
          actorId: data.creatorUserId,
          metadata: { planKey: data.planKey, trialDays },
        });
      }
    }

    return tenant;
  });
}

/**
 * Updates tenant url style.
 */
export async function updateTenantUrlStyle(
  id: string,
  urlStyle: 'path' | 'subdomain' | 'customDomain',
  executor?: DbExecutor,
): Promise<Tenant | null> {
  const exec = executor ?? primaryDbHandle();
  const [record] = await exec
    .update(tenants)
    .set({ urlStyle })
    .where(eq(tenants.id, id))
    .returning();
  const keysToClear = [`tenant:ctx:${id.toLowerCase()}`];
  if (record?.slug) {
    keysToClear.push(`tenant:ctx:${record.slug.toLowerCase()}`);
  }
  await cache.del(...keysToClear);
  return record ?? null;
}

/**
 * Finds active slug redirect.
 */
export async function findActiveSlugRedirect(
  oldSlug: string,
): Promise<TenantSlugHistoryRecord | null> {
  const [record] = await primaryDbHandle()
    .select()
    .from(tenantSlugHistory)
    .where(
      and(
        eq(tenantSlugHistory.oldSlug, oldSlug.trim().toLowerCase()),
        gt(tenantSlugHistory.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return record ?? null;
}

/**
 * Records slug change.
 */
export async function recordSlugChange(
  tenantId: string,
  oldSlug: string,
  daysToRetain: number = 90,
  executor?: DbExecutor,
): Promise<TenantSlugHistoryRecord> {
  const exec = executor ?? primaryDbHandle();
  const normalizedOld = oldSlug.trim().toLowerCase();
  const expiresAt = new Date(Date.now() + daysToRetain * 24 * 60 * 60 * 1000);

  const [record] = await exec
    .insert(tenantSlugHistory)
    .values({
      tenantId,
      oldSlug: normalizedOld,
      changedAt: new Date(),
      expiresAt,
    })
    .onConflictDoUpdate({
      target: tenantSlugHistory.oldSlug,
      set: {
        tenantId,
        changedAt: new Date(),
        expiresAt,
      },
    })
    .returning();

  return record!;
}

export async function invalidateTenantContextCache(
  tenantId: string,
  ...slugs: Array<string | null | undefined>
): Promise<void> {
  const keys = [`tenant:ctx:${tenantId.toLowerCase()}`];
  for (const slug of slugs) {
    const clean = slug?.trim().toLowerCase();
    if (clean) keys.push(`tenant:ctx:${clean}`);
  }
  await cache.del(...new Set(keys));
}

export const tenantsRepo = {
  bumpTenantMemberTokenVersion,
  invalidateTenantContextCache,
  createTenant,
  findTenantById,
  findTenantBySlug,
  findActiveSlugRedirect,
  recordSlugChange,
  updateTenant,
  updateTenantUrlStyle,
  findUserTenants,
  countUserOwnedTenants,
  findAllActiveTenants,
  findMembershipsByUserId,
  addTenantMember,
  findTenantMember,
  findTenantMemberById,
  findTenantMembers,
  findTenantMembersPaginated,
  findTenantMemberDetail,
  updateTenantMemberMetadata,
  softDeleteTenantMember,
  removeTenantMember,
  updateTenantMemberStatus,
  provisionTenantTransaction,
};

/** Revoke workspace claims without invalidating a person's unrelated workspaces. */
export async function bumpTenantMemberTokenVersion(
  tenantId: string,
  memberId: string,
): Promise<void> {
  assertTenantScope(tenantId);
  await tenantDb()
    .update(tenantMembers)
    .set({ tokenVersion: sql`${tenantMembers.tokenVersion} + 1`, statusChangedAt: new Date() })
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId)));
}
