import { and, eq, isNull } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import { departments, shifts, tenantMembers } from '@/db/schema';
import { AppError } from '@/lib/errors';

/**
 * Handles member org defaults.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param executor - Input parameter.
 */
export async function memberOrgDefaults(
  tenantId: string,
  userId: string | undefined,
  executor: DbExecutor,
) {
  if (!userId) return { departmentId: null, shiftId: null };
  const [member] = await executor
    .select({ departmentId: tenantMembers.primaryDepartmentId, shiftId: tenantMembers.shiftId })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
    .limit(1);
  return member ?? { departmentId: null, shiftId: null };
}

/**
 * Validates org scope.
 * @param tenantId - Input parameter.
 * @param scope - Input parameter.
 * @param executor - Input parameter.
 */
export async function validateOrgScope(
  tenantId: string,
  scope: { departmentId?: string | null; shiftId?: string | null },
  executor: DbExecutor,
): Promise<void> {
  if (scope.departmentId) {
    const [department] = await executor
      .select({ id: departments.id })
      .from(departments)
      .where(
        and(
          eq(departments.tenantId, tenantId),
          eq(departments.id, scope.departmentId),
          isNull(departments.deletedAt),
        ),
      )
      .limit(1);
    if (!department) throw AppError.badRequest('Invalid department');
  }
  if (scope.shiftId) {
    const [shift] = await executor
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, scope.shiftId)))
      .limit(1);
    if (!shift) throw AppError.badRequest('Invalid shift');
  }
}
