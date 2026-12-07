import { and, asc, eq, getTableColumns, ilike, isNull, or, sql } from 'drizzle-orm';

import { departments, memberDataScopes, tenantMembers } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { escapeLike } from '@/lib/utils';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';

import { bumpTenantActorContextVersion } from '../hierarchy/hierarchy.service';
import type { CreateDepartmentDto, ListOrgRecordsDto, UpdateDepartmentDto } from '../org.dto';
import { isUniqueViolation } from '../org.errors';

/**
 * Lists departments.
 */
export async function listDepartments(tenantId: string, filters: ListOrgRecordsDto = {}) {
  const policyWhere = await resourcePolicyWhere(tenantId, 'org', {
    ...getTableColumns(departments),
    targetType: sql`'Department'`,
  });
  const pattern = filters.search ? '%' + escapeLike(filters.search) + '%' : undefined;
  const where = and(
    eq(departments.tenantId, tenantId),
    isNull(departments.deletedAt),
    policyWhere,
    pattern ? or(ilike(departments.name, pattern), ilike(departments.code, pattern)) : undefined,
  );
  const executor = tenantDb();
  const query = executor
    .select()
    .from(departments)
    .where(where)
    .orderBy(asc(departments.name), asc(departments.id));
  if (!filters.page && !filters.limit) return { items: await query, meta: undefined };
  const page = filters.page ?? 1;
  const limit = filters.limit ?? 20;
  const [items, total] = await Promise.all([
    query.limit(limit).offset((page - 1) * limit),
    executor.$count(departments, where),
  ]);
  return { items, meta: { page, limit, total } };
}

/**
 * Creates department.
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
    await bumpTenantActorContextVersion(tenantId);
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
    if (dto.parentId !== undefined && dto.parentId !== existing.parentId) {
      await bumpTenantActorContextVersion(tenantId);
    }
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
      .update(tenantMembers)
      .set({ departmentId: null, updatedAt: new Date() })
      .where(
        and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.departmentId, departmentId)),
      );

    await tx
      .delete(memberDataScopes)
      .where(
        and(
          eq(memberDataScopes.tenantId, tenantId),
          eq(memberDataScopes.dimension, 'DEPARTMENT'),
          eq(memberDataScopes.departmentId, departmentId),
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
 * Validates department belongs to tenant.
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
