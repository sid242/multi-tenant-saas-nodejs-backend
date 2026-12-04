import { and, asc, eq, getTableColumns, inArray, isNull, sql } from 'drizzle-orm';

import { departments, memberDataScopes, shifts, tenantGeoAccess, tenantMembers } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import { bumpTenantActorContextVersion } from './hierarchy.service';
import type {
  CreateDepartmentDto,
  CreateShiftDto,
  GeoScopeItemDto,
  UpdateDepartmentDto,
  UpdateMemberScopesDto,
  UpdateShiftDto,
} from './org.dto';

function isUniqueViolation(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === '23505';
}

/**
 * Lists departments.
 * @param tenantId - Input parameter.
 */
export async function listDepartments(tenantId: string) {
  const policyWhere = await resourcePolicyWhere(tenantId, 'org', getTableColumns(departments));
  return tenantDb()
    .select()
    .from(departments)
    .where(and(eq(departments.tenantId, tenantId), isNull(departments.deletedAt), policyWhere))
    .orderBy(asc(departments.name));
}

/**
 * Creates department.
 * @param tenantId - Input parameter.
 * @param dto - Input parameter.
 */
export async function createDepartment(tenantId: string, dto: CreateDepartmentDto) {
  if (dto.parentId) {
    const [parent] = await tenantDb()
      .select({ id: departments.id })
      .from(departments)
      .where(
        and(
          eq(departments.tenantId, tenantId),
          eq(departments.id, dto.parentId),
          isNull(departments.deletedAt),
        ),
      )
      .limit(1);
    if (!parent) {
      throw AppError.badRequest('Parent department not found in this tenant');
    }
  }

  try {
    const [created] = await tenantDb()
      .insert(departments)
      .values({
        tenantId,
        name: dto.name,
        code: dto.code ?? null,
        parentId: dto.parentId ?? null,
      })
      .returning();
    return created;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw AppError.conflict(`Department "${dto.name}" already exists`);
    }
    throw err;
  }
}

/**
 * Updates department.
 * @param tenantId - Input parameter.
 * @param departmentId - Input parameter.
 * @param dto - Input parameter.
 */
export async function updateDepartment(
  tenantId: string,
  departmentId: string,
  dto: UpdateDepartmentDto,
) {
  const [existing] = await tenantDb()
    .select()
    .from(departments)
    .where(
      and(
        eq(departments.tenantId, tenantId),
        eq(departments.id, departmentId),
        isNull(departments.deletedAt),
      ),
    )
    .limit(1);

  if (!existing) {
    throw AppError.notFound('Department not found');
  }

  if (dto.parentId !== undefined && dto.parentId !== null) {
    if (dto.parentId === departmentId) {
      throw AppError.badRequest('Department cannot be its own parent');
    }
    // Verify parent belongs to same tenant and doesn't form a cycle
    let cursor: string | null = dto.parentId;
    const visited = new Set<string>([departmentId]);
    while (cursor) {
      if (visited.has(cursor)) {
        throw AppError.badRequest('Parent department would create a cycle');
      }
      visited.add(cursor);
      const rows: Array<{ id: string; parentId: string | null }> = await tenantDb()
        .select({ id: departments.id, parentId: departments.parentId })
        .from(departments)
        .where(
          and(
            eq(departments.tenantId, tenantId),
            eq(departments.id, cursor),
            isNull(departments.deletedAt),
          ),
        )
        .limit(1);
      const parentRow = rows[0];
      if (!parentRow) {
        if (cursor === dto.parentId) {
          throw AppError.badRequest('Parent department not found in this tenant');
        }
        break;
      }
      cursor = parentRow.parentId;
    }
  }

  try {
    const [updated] = await tenantDb()
      .update(departments)
      .set({
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(departments.tenantId, tenantId), eq(departments.id, departmentId)))
      .returning();
    return updated;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw AppError.conflict(`Department "${dto.name}" already exists`);
    }
    throw err;
  }
}

/**
 * Deletes department.
 * @param tenantId - Input parameter.
 * @param departmentId - Input parameter.
 */
export async function deleteDepartment(tenantId: string, departmentId: string) {
  const deleted = await withTenantTransaction(tenantId, async (tx) => {
    const [existing] = await tx
      .select({ id: departments.id })
      .from(departments)
      .where(
        and(
          eq(departments.tenantId, tenantId),
          eq(departments.id, departmentId),
          isNull(departments.deletedAt),
        ),
      )
      .limit(1);

    if (!existing) {
      throw AppError.notFound('Department not found');
    }

    await tx
      .update(tenantMembers)
      .set({ primaryDepartmentId: null, updatedAt: new Date() })
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.primaryDepartmentId, departmentId),
        ),
      );

    await tx
      .update(departments)
      .set({ parentId: null, updatedAt: new Date() })
      .where(and(eq(departments.tenantId, tenantId), eq(departments.parentId, departmentId)));

    const [archived] = await tx
      .update(departments)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(departments.tenantId, tenantId), eq(departments.id, departmentId)))
      .returning();

    return archived;
  });

  await bumpTenantActorContextVersion(tenantId);
  return deleted;
}

/**
 * Lists shifts.
 * @param tenantId - Input parameter.
 */
export async function listShifts(tenantId: string) {
  const policyWhere = await resourcePolicyWhere(tenantId, 'org', getTableColumns(shifts));
  return tenantDb()
    .select()
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), policyWhere))
    .orderBy(asc(shifts.name));
}

/**
 * Creates shift.
 * @param tenantId - Input parameter.
 * @param dto - Input parameter.
 */
export async function createShift(tenantId: string, dto: CreateShiftDto) {
  try {
    const [created] = await tenantDb()
      .insert(shifts)
      .values({
        tenantId,
        name: dto.name,
        startTime: dto.startTime,
        endTime: dto.endTime,
        timezone: dto.timezone,
      })
      .returning();
    return created;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw AppError.conflict(`Shift "${dto.name}" already exists`);
    }
    throw err;
  }
}

/**
 * Updates shift.
 * @param tenantId - Input parameter.
 * @param shiftId - Input parameter.
 * @param dto - Input parameter.
 */
export async function updateShift(tenantId: string, shiftId: string, dto: UpdateShiftDto) {
  const [existing] = await tenantDb()
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, shiftId)))
    .limit(1);

  if (!existing) {
    throw AppError.notFound('Shift not found');
  }

  try {
    const [updated] = await tenantDb()
      .update(shifts)
      .set({
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.startTime !== undefined ? { startTime: dto.startTime } : {}),
        ...(dto.endTime !== undefined ? { endTime: dto.endTime } : {}),
        ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, shiftId)))
      .returning();
    return updated;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw AppError.conflict(`Shift "${dto.name}" already exists`);
    }
    throw err;
  }
}

/**
 * Deletes shift.
 * @param tenantId - Input parameter.
 * @param shiftId - Input parameter.
 */
export async function deleteShift(tenantId: string, shiftId: string) {
  const [deleted] = await tenantDb()
    .delete(shifts)
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, shiftId)))
    .returning();

  if (!deleted) {
    throw AppError.notFound('Shift not found');
  }

  await bumpTenantActorContextVersion(tenantId);
  return deleted;
}

/**
 * Retrieves member scopes.
 * @param tenantId - Input parameter.
 * @param memberId - Input parameter.
 */
export async function getMemberScopes(tenantId: string, memberId: string) {
  const [member] = await tenantDb()
    .select({
      id: tenantMembers.id,
      primaryDepartmentId: tenantMembers.primaryDepartmentId,
      shiftId: tenantMembers.shiftId,
    })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.id, memberId),
        isNull(tenantMembers.deletedAt),
      ),
    )
    .limit(1);

  if (!member) {
    throw AppError.notFound('Member not found in this tenant');
  }

  const rows = await tenantDb()
    .select()
    .from(memberDataScopes)
    .where(and(eq(memberDataScopes.tenantId, tenantId), eq(memberDataScopes.memberId, memberId)));

  return {
    memberId,
    primaryDepartmentId: member.primaryDepartmentId,
    shiftId: member.shiftId,
    departmentIds: rows
      .filter((r) => r.dimension === 'DEPARTMENT' && r.departmentId)
      .map((r) => r.departmentId!),
    shiftIds: rows.filter((r) => r.dimension === 'SHIFT' && r.shiftId).map((r) => r.shiftId!),
    geoScopes: rows
      .filter((r) => r.dimension === 'GEO' && r.geoLevel !== null && r.geoEntityId !== null)
      .map((r) => ({
        geoLevel: r.geoLevel!,
        geoEntityId: r.geoEntityId!,
        includeChildren: r.includeChildren,
      })),
  };
}

/**
 * Handles replace member scopes.
 * @param tenantId - Input parameter.
 * @param memberId - Input parameter.
 * @param grantedByMemberId - Input parameter.
 * @param dto - Input parameter.
 */
export async function replaceMemberScopes(
  tenantId: string,
  memberId: string,
  grantedByMemberId: string | null,
  dto: UpdateMemberScopesDto,
) {
  await withTenantTransaction(tenantId, async (tx) => {
    const [member] = await tx
      .select({ id: tenantMembers.id })
      .from(tenantMembers)
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.id, memberId),
          isNull(tenantMembers.deletedAt),
        ),
      )
      .limit(1);

    if (!member) {
      throw AppError.notFound('Member not found in this tenant');
    }

    if (dto.departmentIds !== undefined) {
      const uniqueDeptIds = Array.from(new Set(dto.departmentIds));
      if (uniqueDeptIds.length > 0) {
        const foundDepts = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(
            and(
              eq(departments.tenantId, tenantId),
              inArray(departments.id, uniqueDeptIds),
              isNull(departments.deletedAt),
            ),
          );
        if (foundDepts.length !== uniqueDeptIds.length) {
          throw AppError.badRequest('One or more departments do not belong to this tenant');
        }
      }

      await tx
        .delete(memberDataScopes)
        .where(
          and(
            eq(memberDataScopes.tenantId, tenantId),
            eq(memberDataScopes.memberId, memberId),
            eq(memberDataScopes.dimension, 'DEPARTMENT'),
          ),
        );

      if (uniqueDeptIds.length > 0) {
        await tx.insert(memberDataScopes).values(
          uniqueDeptIds.map((departmentId) => ({
            tenantId,
            memberId,
            dimension: 'DEPARTMENT' as const,
            departmentId,
            grantedByMemberId,
          })),
        );
      }
    }

    if (dto.shiftIds !== undefined) {
      const uniqueShiftIds = Array.from(new Set(dto.shiftIds));
      if (uniqueShiftIds.length > 0) {
        const foundShifts = await tx
          .select({ id: shifts.id })
          .from(shifts)
          .where(and(eq(shifts.tenantId, tenantId), inArray(shifts.id, uniqueShiftIds)));
        if (foundShifts.length !== uniqueShiftIds.length) {
          throw AppError.badRequest('One or more shifts do not belong to this tenant');
        }
      }

      await tx
        .delete(memberDataScopes)
        .where(
          and(
            eq(memberDataScopes.tenantId, tenantId),
            eq(memberDataScopes.memberId, memberId),
            eq(memberDataScopes.dimension, 'SHIFT'),
          ),
        );

      if (uniqueShiftIds.length > 0) {
        await tx.insert(memberDataScopes).values(
          uniqueShiftIds.map((shiftId) => ({
            tenantId,
            memberId,
            dimension: 'SHIFT' as const,
            shiftId,
            grantedByMemberId,
          })),
        );
      }
    }

    if (dto.geoScopes !== undefined) {
      const deduped = new Map<string, GeoScopeItemDto>();
      for (const item of dto.geoScopes) {
        deduped.set(`${item.geoLevel}:${item.geoEntityId}`, item);
      }
      const uniqueGeo = Array.from(deduped.values());

      await tx
        .delete(memberDataScopes)
        .where(
          and(
            eq(memberDataScopes.tenantId, tenantId),
            eq(memberDataScopes.memberId, memberId),
            eq(memberDataScopes.dimension, 'GEO'),
          ),
        );

      if (uniqueGeo.length > 0) {
        await tx.insert(memberDataScopes).values(
          uniqueGeo.map((g) => ({
            tenantId,
            memberId,
            dimension: 'GEO' as const,
            geoLevel: g.geoLevel,
            geoEntityId: g.geoEntityId,
            includeChildren: g.includeChildren,
            grantedByMemberId,
          })),
        );
      }
    }
  });

  await bumpTenantActorContextVersion(tenantId);
  return getMemberScopes(tenantId, memberId);
}

/**
 * Retrieves tenant geo access.
 * @param tenantId - Input parameter.
 */
export async function getTenantGeoAccess(tenantId: string) {
  return tenantDb()
    .select()
    .from(tenantGeoAccess)
    .where(eq(tenantGeoAccess.tenantId, tenantId))
    .orderBy(asc(tenantGeoAccess.geoLevel), asc(tenantGeoAccess.geoEntityId));
}

/**
 * Handles replace tenant geo access.
 * @param tenantId - Input parameter.
 * @param items - Input parameter.
 */
export async function replaceTenantGeoAccess(tenantId: string, items: GeoScopeItemDto[]) {
  const deduped = new Map<string, GeoScopeItemDto>();
  for (const item of items) {
    deduped.set(`${item.geoLevel}:${item.geoEntityId}`, item);
  }
  const uniqueItems = Array.from(deduped.values());

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.delete(tenantGeoAccess).where(eq(tenantGeoAccess.tenantId, tenantId));
    if (uniqueItems.length > 0) {
      await tx.insert(tenantGeoAccess).values(
        uniqueItems.map((item) => ({
          tenantId,
          geoLevel: item.geoLevel,
          geoEntityId: item.geoEntityId,
          includeChildren: item.includeChildren,
        })),
      );
    }
  });

  await bumpTenantActorContextVersion(tenantId);
  return getTenantGeoAccess(tenantId);
}

/**
 * Validates department belongs to tenant.
 * @param tenantId - Input parameter.
 * @param departmentId - Input parameter.
 */
export async function validateDepartmentBelongsToTenant(
  tenantId: string,
  departmentId: string,
): Promise<void> {
  const [dept] = await tenantDb()
    .select({ id: departments.id })
    .from(departments)
    .where(
      and(
        eq(departments.tenantId, tenantId),
        eq(departments.id, departmentId),
        isNull(departments.deletedAt),
      ),
    )
    .limit(1);
  if (!dept) {
    throw AppError.badRequest('Department not found in this tenant');
  }
}

/**
 * Validates shift belongs to tenant.
 * @param tenantId - Input parameter.
 * @param shiftId - Input parameter.
 */
export async function validateShiftBelongsToTenant(
  tenantId: string,
  shiftId: string,
): Promise<void> {
  const [shift] = await tenantDb()
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, shiftId)))
    .limit(1);
  if (!shift) {
    throw AppError.badRequest('Shift not found in this tenant');
  }
}

/**
 * Finds operator member id.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 */
export async function findOperatorMemberId(
  tenantId: string,
  userId: string,
): Promise<string | null> {
  const [row] = await tenantDb()
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.userId, userId),
        sql`${tenantMembers.deletedAt} IS NULL`,
      ),
    )
    .limit(1);
  return row?.id ?? null;
}
