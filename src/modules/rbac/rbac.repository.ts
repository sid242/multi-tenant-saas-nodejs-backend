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
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  appModules,
  permissions,
  rolePermissions,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenantModules,
  userGroupMembers,
  userGroupRoles,
  userGroups,
  type AppModule,
  type NewAppModule,
  type NewPermission,
  type NewRoleRecord,
  type Permission,
  type RoleRecord,
} from '@/db/schema/index';
import {
  assertTenantScope,
  currentTenantCtx,
  primaryDbHandle,
  tenantDb,
} from '@/db/tenancy/context';
import { resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import type { DomainModuleDefinition } from './modules.types';
import { canonicalTenantRoleKey } from './role-keys';

export type { AppModule, NewAppModule, Permission, NewPermission, RoleRecord, NewRoleRecord };

export interface ModuleWithPermissions extends AppModule {
  permissions: Permission[];
}

/** Finds all modules with permissions. */
export async function findAllModulesWithPermissions(): Promise<ModuleWithPermissions[]> {
  const primaryDb = primaryDbHandle();
  const modulesList = await primaryDb.select().from(appModules).orderBy(asc(appModules.sortOrder));
  const permissionsList = await primaryDb.select().from(permissions).orderBy(asc(permissions.name));

  const permsByModule = new Map<string, Permission[]>();
  for (const perm of permissionsList) {
    const list = permsByModule.get(perm.moduleId) ?? [];
    list.push(perm);
    permsByModule.set(perm.moduleId, list);
  }

  return modulesList.map((m) => ({
    ...m,
    permissions: permsByModule.get(m.id) ?? [],
  }));
}

/**
 * Finds module by id.
 * @param id - Input parameter.
 */
export async function findModuleById(id: string): Promise<AppModule | null> {
  const [record] = await primaryDbHandle()
    .select()
    .from(appModules)
    .where(eq(appModules.id, id))
    .limit(1);
  return record ?? null;
}

/**
 * Finds module by key.
 * @param key - Input parameter.
 */
export async function findModuleByKey(key: string): Promise<AppModule | null> {
  const [record] = await primaryDbHandle()
    .select()
    .from(appModules)
    .where(eq(appModules.key, key))
    .limit(1);
  return record ?? null;
}

/**
 * Creates module.
 * @param data - Input parameter.
 */
export async function createModule(data: NewAppModule): Promise<AppModule> {
  const [record] = await primaryDbHandle().insert(appModules).values(data).returning();
  return record!;
}

/**
 * Updates module.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updateModule(
  id: string,
  data: Partial<NewAppModule>,
): Promise<AppModule | null> {
  const [record] = await primaryDbHandle()
    .update(appModules)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(appModules.id, id))
    .returning();
  return record ?? null;
}

/**
 * Deletes module.
 * @param id - Input parameter.
 */
export async function deleteModule(id: string): Promise<boolean> {
  const [deleted] = await primaryDbHandle()
    .delete(appModules)
    .where(eq(appModules.id, id))
    .returning();
  return !!deleted;
}

/**
 * Synchronizes system modules.
 * @param definitions - Input parameter.
 */
export async function syncSystemModules(definitions: DomainModuleDefinition[]): Promise<void> {
  const primaryDb = primaryDbHandle();
  for (const def of definitions) {
    // 1. Upsert AppModule
    const [moduleRecord] = await primaryDb
      .insert(appModules)
      .values({
        key: def.key,
        name: def.name,
        description: def.description,
        icon: def.icon,
        sortOrder: def.sortOrder ?? 0,
        isSystem: true,
      })
      .onConflictDoUpdate({
        target: appModules.key,
        set: {
          name: def.name,
          description: def.description,
          icon: def.icon,
          sortOrder: def.sortOrder ?? 0,
        },
      })
      .returning();

    if (!moduleRecord) continue;

    // 2. Upsert permissions linked to this module
    for (const perm of def.permissions) {
      const parts = perm.key.split(':');
      const resource = perm.resource ?? parts[0] ?? 'general';
      const action = perm.action ?? parts[1] ?? 'manage';
      const code = perm.code ?? perm.key;
      const scope = perm.scope ?? 'TENANT';
      const riskLevel = perm.riskLevel ?? 'LOW';
      const isSystem = perm.isSystem ?? true;
      const isAssignable = perm.isAssignable ?? true;

      await primaryDb
        .insert(permissions)
        .values({
          moduleId: moduleRecord.id,
          key: perm.key,
          code,
          name: perm.name,
          description: perm.description,
          action,
          resource,
          scope,
          riskLevel,
          isSystem,
          isAssignable,
        })
        .onConflictDoUpdate({
          target: permissions.key,
          set: {
            moduleId: moduleRecord.id,
            code,
            name: perm.name,
            description: perm.description,
            action,
            resource,
            scope,
            riskLevel,
            isSystem,
            isAssignable,
          },
        });
    }
  }
}

/** Finds all permissions. */
export async function findAllPermissions(): Promise<Permission[]> {
  return primaryDbHandle().select().from(permissions).orderBy(asc(permissions.name));
}

/**
 * Finds permission by key.
 * @param key - Input parameter.
 */
export async function findPermissionByKey(key: string): Promise<Permission | null> {
  const [record] = await primaryDbHandle()
    .select()
    .from(permissions)
    .where(eq(permissions.key, key))
    .limit(1);
  return record ?? null;
}

/**
 * Finds permission by id.
 * @param id - Input parameter.
 */
export async function findPermissionById(id: string): Promise<Permission | null> {
  const [record] = await primaryDbHandle()
    .select()
    .from(permissions)
    .where(eq(permissions.id, id))
    .limit(1);
  return record ?? null;
}

/**
 * Finds permissions by module id.
 * @param moduleId - Input parameter.
 */
export async function findPermissionsByModuleId(moduleId: string): Promise<Permission[]> {
  return primaryDbHandle()
    .select()
    .from(permissions)
    .where(eq(permissions.moduleId, moduleId))
    .orderBy(asc(permissions.name));
}

/**
 * Creates permission.
 * @param data - Input parameter.
 */
export async function createPermission(data: NewPermission): Promise<Permission> {
  const [record] = await primaryDbHandle().insert(permissions).values(data).returning();
  return record!;
}

/**
 * Creates permissions batch.
 * @param data - Input parameter.
 */
export async function createPermissionsBatch(data: NewPermission[]): Promise<Permission[]> {
  if (data.length === 0) return [];
  return primaryDbHandle().insert(permissions).values(data).returning();
}

/**
 * Updates permission.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updatePermission(
  id: string,
  data: Partial<NewPermission>,
): Promise<Permission | null> {
  const [record] = await primaryDbHandle()
    .update(permissions)
    .set(data)
    .where(eq(permissions.id, id))
    .returning();
  return record ?? null;
}

/**
 * Deletes permission.
 * @param id - Input parameter.
 */
export async function deletePermission(id: string): Promise<boolean> {
  const [deleted] = await primaryDbHandle()
    .delete(permissions)
    .where(eq(permissions.id, id))
    .returning();
  return !!deleted;
}

/**
 * Finds roles by tenant.
 * @param tenantId - Input parameter.
 */
export async function findRolesByTenant(tenantId?: string | null): Promise<RoleRecord[]> {
  if (tenantId) {
    assertTenantScope(tenantId);
    const globalRoles = await primaryDbHandle().select().from(roles).where(isNull(roles.tenantId));

    const customRoles = await tenantDb().select().from(roles).where(eq(roles.tenantId, tenantId));

    return [...globalRoles, ...customRoles];
  }
  return primaryDbHandle().select().from(roles).where(isNull(roles.tenantId));
}

/**
 * Finds role by id.
 * @param id - Input parameter.
 */
export async function findRoleById(id: string): Promise<RoleRecord | null> {
  const ctx = currentTenantCtx();
  if (ctx?.tenantId) {
    const [record] = await tenantDb().select().from(roles).where(eq(roles.id, id)).limit(1);
    if (record) return record;
  }
  const [record] = await primaryDbHandle().select().from(roles).where(eq(roles.id, id)).limit(1);
  return record ?? null;
}

/**
 * Finds role by code.
 * @param code - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function findRoleByCode(
  code: string,
  tenantId?: string | null,
): Promise<RoleRecord | null> {
  if (tenantId) {
    assertTenantScope(tenantId);
    const [record] = await tenantDb()
      .select()
      .from(roles)
      .where(and(eq(roles.code, code), eq(roles.tenantId, tenantId)))
      .limit(1);
    if (record) return record;
  }
  const [record] = await primaryDbHandle()
    .select()
    .from(roles)
    .where(and(eq(roles.code, code), isNull(roles.tenantId)))
    .limit(1);
  return record ?? null;
}

/**
 * Creates role.
 * @param data - Input parameter.
 */
export async function createRole(data: NewRoleRecord): Promise<RoleRecord> {
  const target = data.tenantId ? (assertTenantScope(data.tenantId), tenantDb()) : primaryDbHandle();
  const [record] = await target.insert(roles).values(data).returning();
  return record!;
}

/**
 * Updates role.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updateRole(
  id: string,
  data: { name?: string; description?: string; isActive?: boolean },
): Promise<RoleRecord | null> {
  const ctx = currentTenantCtx();
  const target = ctx?.tenantId ? tenantDb() : primaryDbHandle();
  const [record] = await target
    .update(roles)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(roles.id, id))
    .returning();
  if (record) return record;
  if (ctx?.tenantId) {
    const [globalRec] = await primaryDbHandle()
      .update(roles)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(roles.id, id))
      .returning();
    return globalRec ?? null;
  }
  return null;
}

/**
 * Deletes role.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function deleteRole(id: string, tenantId?: string | null): Promise<boolean> {
  const ctx = currentTenantCtx();
  const resolvedTenantId = tenantId ?? ctx?.tenantId ?? null;
  const target = resolvedTenantId ? tenantDb() : primaryDbHandle();
  const conditions = [eq(roles.id, id)];
  if (resolvedTenantId) {
    assertTenantScope(resolvedTenantId);
    conditions.push(eq(roles.tenantId, resolvedTenantId));
  }
  const [deleted] = await target
    .delete(roles)
    .where(and(...conditions))
    .returning();
  return !!deleted;
}

/**
 * Retrieves role permission keys.
 * @param roleId - Input parameter.
 */
export async function getRolePermissionKeys(roleId: string): Promise<string[]> {
  const ctx = currentTenantCtx();
  const target = ctx?.tenantId ? tenantDb() : primaryDbHandle();
  const rows = await target
    .select({ key: permissions.key })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, roleId));

  if (rows.length === 0 && ctx?.tenantId) {
    const primaryRows = await primaryDbHandle()
      .select({ key: permissions.key })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, roleId));
    return primaryRows.map((r) => r.key);
  }

  return rows.map((r) => r.key);
}

/**
 * Sets role permissions.
 * @param roleId - Input parameter.
 * @param permissionIds - Input parameter.
 */
export async function setRolePermissions(roleId: string, permissionIds: string[]): Promise<void> {
  const ctx = currentTenantCtx();
  const target = ctx?.tenantId ? tenantDb() : primaryDbHandle();
  await target.transaction(async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    if (permissionIds.length > 0) {
      await tx.insert(rolePermissions).values(
        permissionIds.map((permissionId) => ({
          roleId,
          permissionId,
        })),
      );
    }
  });
}

/** Handles active member role grants condition. */
export function activeMemberRoleGrantsCondition() {
  const now = sql`now()`;
  return and(
    or(isNull(tenantMemberRoles.validFrom), lte(tenantMemberRoles.validFrom, now)),
    or(isNull(tenantMemberRoles.validTo), gt(tenantMemberRoles.validTo, now)),
  );
}

/**
 * Assigns role to member.
 * @param memberId - Input parameter.
 * @param roleId - Input parameter.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function assignRoleToMember(
  memberId: string,
  roleId: string,
  tenantId?: string,
  options?: {
    validFrom?: Date | null;
    validTo?: Date | null;
    grantedByMemberId?: string | null;
  },
): Promise<void> {
  let resolvedTenantId = tenantId;
  const target = tenantDb();
  if (!resolvedTenantId) {
    const [member] = await target
      .select({ tenantId: tenantMembers.tenantId })
      .from(tenantMembers)
      .where(eq(tenantMembers.id, memberId))
      .limit(1);
    resolvedTenantId = member?.tenantId;
  }
  if (!resolvedTenantId) throw new Error('Member must belong to a tenant before assigning a role');
  assertTenantScope(resolvedTenantId);
  const validFrom = options?.validFrom ?? null;
  const validTo = options?.validTo ?? null;
  const grantedByMemberId = options?.grantedByMemberId ?? null;
  await target
    .insert(tenantMemberRoles)
    .values({
      memberId,
      roleId,
      tenantId: resolvedTenantId,
      validFrom,
      validTo,
      grantedByMemberId,
    })
    .onConflictDoUpdate({
      target: [tenantMemberRoles.memberId, tenantMemberRoles.roleId],
      set: {
        validFrom,
        validTo,
        grantedByMemberId,
      },
    });
}

/**
 * Removes role from member.
 * @param memberId - Input parameter.
 * @param roleId - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function removeRoleFromMember(
  memberId: string,
  roleId: string,
  tenantId?: string,
): Promise<void> {
  const resolvedTenantId = tenantId ?? currentTenantCtx()?.tenantId;
  const conditions = [
    eq(tenantMemberRoles.memberId, memberId),
    eq(tenantMemberRoles.roleId, roleId),
  ];
  if (resolvedTenantId) {
    assertTenantScope(resolvedTenantId);
    conditions.push(eq(tenantMemberRoles.tenantId, resolvedTenantId));
  }
  await tenantDb()
    .delete(tenantMemberRoles)
    .where(and(...conditions));
}

/**
 * Retrieves member roles.
 * @param memberId - Input parameter.
 */
export async function getMemberRoles(memberId: string): Promise<RoleRecord[]> {
  return tenantDb()
    .select({
      id: roles.id,
      tenantId: roles.tenantId,
      code: roles.code,
      name: roles.name,
      description: roles.description,
      scope: roles.scope,
      isActive: roles.isActive,
      isSystem: roles.isSystem,
      createdAt: roles.createdAt,
      updatedAt: roles.updatedAt,
    })
    .from(tenantMemberRoles)
    .innerJoin(roles, eq(tenantMemberRoles.roleId, roles.id))
    .where(
      and(
        eq(tenantMemberRoles.memberId, memberId),
        eq(roles.isActive, true),
        activeMemberRoleGrantsCondition(),
      ),
    );
}

/**
 * Counts how many members currently hold a specific role.
 * Used to block deleting roles that are still in active use.
 */
export async function countMembersAssignedToRole(roleId: string): Promise<number> {
  const target = currentTenantCtx()?.tenantId ? tenantDb() : primaryDbHandle();
  const [result] = await target
    .select({ count: sql<number>`count(*)::int` })
    .from(tenantMemberRoles)
    .where(eq(tenantMemberRoles.roleId, roleId));
  return result?.count ?? 0;
}

/**
 * Counts how many groups currently hold a specific role.
 */
export async function countGroupsAssignedToRole(roleId: string): Promise<number> {
  const target = currentTenantCtx()?.tenantId ? tenantDb() : primaryDbHandle();
  const [result] = await target
    .select({ count: sql<number>`count(*)::int` })
    .from(userGroupRoles)
    .where(eq(userGroupRoles.roleId, roleId));
  return result?.count ?? 0;
}

export interface RoleWithCountsAndPermissions extends RoleRecord {
  assignedUsersCount: number;
  assignedGroupsCount: number;
  permissions: string[];
}

export interface ListRolesResult {
  items: RoleWithCountsAndPermissions[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Lists roles with filters.
 * @param tenantId - Input parameter.
 * @param filters - Input parameter.
 */
export async function listRolesWithFilters(
  tenantId: string | null,
  filters: {
    search?: string;
    scope?: string;
    status?: string;
    isSystem?: string;
    module?: string;
    permission?: string;
    page?: number;
    limit?: number;
    sortBy?: 'name' | 'code' | 'createdAt' | 'updatedAt';
    sortOrder?: 'asc' | 'desc';
  },
): Promise<ListRolesResult> {
  const page = Math.max(1, filters?.page ?? 1);
  const limit = Math.max(1, Math.min(100, filters?.limit ?? 20));
  const offset = (page - 1) * limit;

  if (tenantId) {
    assertTenantScope(tenantId);
  }
  const exec = tenantId ? tenantDb() : primaryDbHandle();

  const conditions: (SQL | undefined)[] = [];

  // Tenant scoping: for tenant callers, include their tenant's roles and global system roles
  if (tenantId) {
    const policyWhere = await resourcePolicyWhere(tenantId, 'roles', getTableColumns(roles));
    conditions.push(or(eq(roles.tenantId, tenantId), isNull(roles.tenantId)));
    if (policyWhere) conditions.push(policyWhere);
  } else {
    // Platform / global callers
    if (filters?.scope === 'TENANT') {
      conditions.push(isNotNull(roles.tenantId));
    } else if (filters?.scope === 'PLATFORM') {
      conditions.push(isNull(roles.tenantId));
    }
  }

  if (filters?.scope && filters.scope !== 'ALL') {
    conditions.push(eq(roles.scope, filters.scope));
  }

  if (filters?.status === 'ACTIVE') {
    conditions.push(eq(roles.isActive, true));
  } else if (filters?.status === 'ARCHIVED') {
    conditions.push(eq(roles.isActive, false));
  }

  if (filters?.isSystem === 'true') {
    conditions.push(eq(roles.isSystem, true));
  } else if (filters?.isSystem === 'false') {
    conditions.push(eq(roles.isSystem, false));
  }

  if (filters?.search && filters.search.trim()) {
    const searchPattern = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(roles.name, searchPattern),
        ilike(roles.code, searchPattern),
        ilike(roles.description, searchPattern),
      ),
    );
  }

  if (filters?.module && filters.module.trim()) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM "RolePermission" rp
        INNER JOIN "Permission" p ON rp."permissionId" = p."id"
        INNER JOIN "AppModule" m ON p."moduleId" = m."id"
        WHERE rp."roleId" = "AppRole"."id" AND m."key" = ${filters.module.trim()}
      )`,
    );
  }

  if (filters?.permission && filters.permission.trim()) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM "RolePermission" rp
        INNER JOIN "Permission" p ON rp."permissionId" = p."id"
        WHERE rp."roleId" = "AppRole"."id" AND (p."key" = ${filters.permission.trim()} OR p."code" = ${filters.permission.trim()})
      )`,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  // Total count query
  const [countResult] = await exec
    .select({ count: sql<number>`count(*)::int` })
    .from(roles)
    .where(whereClause);
  const total = countResult?.count ?? 0;

  // Sorting
  const roleSortColumns = {
    name: roles.name,
    code: roles.code,
    updatedAt: roles.updatedAt,
  } as const;
  const sortCol =
    (filters?.sortBy && filters.sortBy in roleSortColumns
      ? roleSortColumns[filters.sortBy as keyof typeof roleSortColumns]
      : undefined) ?? roles.createdAt;
  const orderFn = filters?.sortOrder === 'asc' ? asc : desc;

  // Select roles with counts
  const rolesRows = await exec
    .select({
      id: roles.id,
      tenantId: roles.tenantId,
      code: roles.code,
      name: roles.name,
      description: roles.description,
      scope: roles.scope,
      isActive: roles.isActive,
      isSystem: roles.isSystem,
      createdAt: roles.createdAt,
      updatedAt: roles.updatedAt,
      assignedUsersCount: sql<number>`(SELECT count(*)::int FROM "TenantMemberRole" WHERE "TenantMemberRole"."roleId" = "AppRole"."id")`,
      assignedGroupsCount: sql<number>`(SELECT count(*)::int FROM "UserGroupRole" WHERE "UserGroupRole"."roleId" = "AppRole"."id")`,
    })
    .from(roles)
    .where(whereClause)
    .orderBy(orderFn(sortCol))
    .limit(limit)
    .offset(offset);

  // Fetch permissions for returned roles
  const roleIds = rolesRows.map((r) => r.id);
  const permsByRole = new Map<string, string[]>();
  if (roleIds.length > 0) {
    const rolePermRows = await exec
      .select({
        roleId: rolePermissions.roleId,
        permissionKey: permissions.key,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(inArray(rolePermissions.roleId, roleIds));

    for (const row of rolePermRows) {
      const list = permsByRole.get(row.roleId) ?? [];
      list.push(row.permissionKey);
      permsByRole.set(row.roleId, list);
    }
  }

  const items: RoleWithCountsAndPermissions[] = rolesRows.map((r) => ({
    ...r,
    assignedUsersCount: Number(r.assignedUsersCount ?? 0),
    assignedGroupsCount: Number(r.assignedGroupsCount ?? 0),
    permissions: permsByRole.get(r.id) ?? [],
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Counts the number of active members in a tenant who hold the OWNER role.
 * Used to enforce the Last-Owner invariant and protect against tenant orphaning.
 */
export async function countTenantOwners(tenantId: string): Promise<number> {
  assertTenantScope(tenantId);
  const [result] = await tenantDb()
    .select({ count: sql<number>`count(distinct ${tenantMembers.id})::int` })
    .from(tenantMembers)
    .innerJoin(tenantMemberRoles, eq(tenantMembers.id, tenantMemberRoles.memberId))
    .innerJoin(roles, eq(tenantMemberRoles.roleId, roles.id))
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.status, 'ACTIVE'),
        eq(roles.code, 'OWNER'),
        eq(roles.isSystem, true),
        eq(roles.scope, 'TENANT'),
        isNull(roles.tenantId),
        activeMemberRoleGrantsCondition(),
      ),
    );
  return result?.count ?? 0;
}

export interface EffectivePermissionsResult {
  roles: string[];
  roleIds?: string[];
  groupIds?: string[];
  groupSlugs?: string[];
  permissions: string[];
  provenance?: {
    directRoles: string[];
    groupRoles: string[];
  };
}

/**
 * Resolves all distinct permissions for a user within a specific tenant across all their assigned active roles
 * (both directly assigned roles and inherited through active user groups).
 */
export async function getEffectivePermissions(
  tenantId: string,
  userId: string,
): Promise<EffectivePermissionsResult> {
  assertTenantScope(tenantId);
  const exec = tenantDb();

  const [member] = await exec
    .select()
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.userId, userId),
        eq(tenantMembers.status, 'ACTIVE'),
      ),
    )
    .limit(1);

  if (!member) {
    return {
      roles: [],
      groupIds: [],
      groupSlugs: [],
      permissions: [],
      provenance: { directRoles: [], groupRoles: [] },
    };
  }

  // 1. Direct active member roles
  const directRoles = await getMemberRoles(member.id);

  // 2. Active group memberships + roles inherited through active tenant user groups
  const activeGroups = await exec
    .selectDistinct({
      id: userGroups.id,
      slug: userGroups.slug,
    })
    .from(userGroupMembers)
    .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
    .where(
      and(
        eq(userGroupMembers.userId, userId),
        eq(userGroupMembers.tenantId, tenantId),
        eq(userGroups.status, 'ACTIVE'),
      ),
    );
  const groupIds = activeGroups.map((g) => g.id);
  const groupSlugs = activeGroups.map((g) => g.slug);

  const groupRoles = await exec
    .select({
      id: roles.id,
      tenantId: roles.tenantId,
      code: roles.code,
      name: roles.name,
      description: roles.description,
      scope: roles.scope,
      isActive: roles.isActive,
      isSystem: roles.isSystem,
      createdAt: roles.createdAt,
      updatedAt: roles.updatedAt,
    })
    .from(userGroupMembers)
    .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
    .innerJoin(userGroupRoles, eq(userGroupMembers.groupId, userGroupRoles.groupId))
    .innerJoin(roles, eq(userGroupRoles.roleId, roles.id))
    .where(
      and(
        eq(userGroupMembers.userId, userId),
        eq(userGroupMembers.tenantId, tenantId),
        eq(userGroups.status, 'ACTIVE'),
        eq(roles.isActive, true),
      ),
    );

  const directRoleNames = directRoles.map((r) => r.name);
  const groupRoleNames = groupRoles.map((r) => r.name);

  // Combine unique active roles
  const combinedMap = new Map<string, RoleRecord>();
  for (const r of directRoles) combinedMap.set(r.id, r);
  for (const r of groupRoles) combinedMap.set(r.id, r);

  const allAssignedRoles = Array.from(combinedMap.values());
  if (allAssignedRoles.length === 0) {
    return {
      roles: [],
      roleIds: [],
      groupIds,
      groupSlugs,
      permissions: [],
      provenance: { directRoles: directRoleNames, groupRoles: groupRoleNames },
    };
  }

  const roleIds = allAssignedRoles.map((r) => r.id);
  const roleNames = Array.from(new Set(allAssignedRoles.map(canonicalTenantRoleKey)));

  // Filter out permissions belonging to modules that have been explicitly disabled for this tenant
  const disabledModules = await exec
    .select({ moduleId: tenantModules.moduleId })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.isEnabled, false)));
  const disabledModuleIds = disabledModules.map((d) => d.moduleId);

  const whereClause =
    disabledModuleIds.length > 0
      ? and(
          inArray(rolePermissions.roleId, roleIds),
          notInArray(permissions.moduleId, disabledModuleIds),
        )
      : inArray(rolePermissions.roleId, roleIds);

  const perms = await exec
    .selectDistinct({ key: permissions.key })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(whereClause);

  return {
    roles: roleNames,
    roleIds,
    groupIds,
    groupSlugs,
    permissions: perms.map((p) => p.key),
    provenance: {
      directRoles: directRoleNames,
      groupRoles: groupRoleNames,
    },
  };
}

/**
 * Sets tenant module enabled.
 * @param tenantId - Input parameter.
 * @param moduleId - Input parameter.
 * @param isEnabled - Input parameter.
 */
export async function setTenantModuleEnabled(
  tenantId: string,
  moduleId: string,
  isEnabled: boolean,
): Promise<void> {
  assertTenantScope(tenantId);
  await tenantDb()
    .insert(tenantModules)
    .values({ tenantId, moduleId, isEnabled })
    .onConflictDoUpdate({
      target: [tenantModules.tenantId, tenantModules.moduleId],
      set: { isEnabled },
    });
}

/**
 * Retrieves tenant modules.
 * @param tenantId - Input parameter.
 */
export async function getTenantModules(tenantId: string): Promise<
  Array<{
    id: string;
    key: string;
    name: string;
    description: string | null;
    icon: string | null;
    sortOrder: number;
    isEnabled: boolean;
  }>
> {
  assertTenantScope(tenantId);
  const allModules = await primaryDbHandle()
    .select()
    .from(appModules)
    .orderBy(asc(appModules.sortOrder));
  const overrides = await tenantDb()
    .select()
    .from(tenantModules)
    .where(eq(tenantModules.tenantId, tenantId));

  const overrideMap = new Map(overrides.map((o) => [o.moduleId, o.isEnabled]));

  return allModules.map((m) => ({
    id: m.id,
    key: m.key,
    name: m.name,
    description: m.description,
    icon: m.icon,
    sortOrder: m.sortOrder,
    isEnabled: overrideMap.has(m.id) ? overrideMap.get(m.id)! : true,
  }));
}

/**
 * Finds disabled tenant modules.
 * @param tenantId - Input parameter.
 */
export async function findDisabledTenantModules(
  tenantId: string,
): Promise<Array<{ id: string; key: string }>> {
  assertTenantScope(tenantId);
  const disabledModules = await tenantDb()
    .select({ moduleId: tenantModules.moduleId })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.isEnabled, false)));

  const moduleIds = disabledModules.map((d) => d.moduleId);
  if (moduleIds.length === 0) return [];

  return primaryDbHandle()
    .select({ id: appModules.id, key: appModules.key })
    .from(appModules)
    .where(inArray(appModules.id, moduleIds));
}

export const rbacRepo = {
  findAllModulesWithPermissions,
  findModuleById,
  findModuleByKey,
  createModule,
  updateModule,
  deleteModule,
  findPermissionsByModuleId,
  findPermissionById,
  findPermissionByKey,
  createPermission,
  createPermissionsBatch,
  updatePermission,
  deletePermission,
  findAllPermissions,
  findRoleById,
  findRoleByCode,
  findRolesByTenant,
  listRolesWithFilters,
  createRole,
  updateRole,
  deleteRole,
  getRolePermissionKeys,
  setRolePermissions,
  assignRoleToMember,
  removeRoleFromMember,
  getMemberRoles,
  countMembersAssignedToRole,
  countGroupsAssignedToRole,
  countTenantOwners,
  getEffectivePermissions,
  setTenantModuleEnabled,
  getTenantModules,
  syncSystemModules,
};
