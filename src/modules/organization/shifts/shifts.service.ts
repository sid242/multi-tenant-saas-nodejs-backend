import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';

import { shifts } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';

import { bumpTenantActorContextVersion } from '../hierarchy/hierarchy.service';
import type { CreateShiftDto, UpdateShiftDto } from '../org.dto';
import { isForeignKeyViolation, isUniqueViolation } from '../org.errors';

/**
 * Lists shifts.
 */
export async function listShifts(tenantId: string) {
  const policyWhere = await resourcePolicyWhere(tenantId, 'org', {
    ...getTableColumns(shifts),
    targetType: sql`'Shift'`,
    code: sql`NULL`,
  });
  return tenantDb()
    .select()
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), policyWhere))
    .orderBy(asc(shifts.name));
}

/**
 * Creates shift.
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
 */
export async function deleteShift(tenantId: string, shiftId: string) {
  try {
    const [deleted] = await tenantDb()
      .delete(shifts)
      .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, shiftId)))
      .returning();

    if (!deleted) {
      throw AppError.notFound('Shift not found');
    }

    await bumpTenantActorContextVersion(tenantId);
    return deleted;
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      throw AppError.conflict(
        'Cannot delete shift because it is still referenced by members or records',
      );
    }
    throw err;
  }
}

/**
 * Validates shift belongs to tenant.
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
