import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import { departments, shifts, tenantMembers } from '@/db/schema';
import { attachUsers } from '@/lib/attach-users';
import { AppError } from '@/lib/errors';

/**
 * Handles member org defaults.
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

export interface DepartmentOption {
  id: string;
  name: string;
  code: string | null;
}

export interface ShiftOption {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  timezone: string;
}

export interface MemberOption {
  id: string;
  userId: string;
  name: string | null;
  email: string;
  departmentId: string | null;
  jobTitle: string | null;
}

/**
 * Lists active departments for workspace dropdowns without admin-only PBAC restrictions.
 */
export async function listDepartmentOptions(
  tenantId: string,
  executor: DbExecutor,
): Promise<DepartmentOption[]> {
  return executor
    .select({
      id: departments.id,
      name: departments.name,
      code: departments.code,
    })
    .from(departments)
    .where(and(eq(departments.tenantId, tenantId), isNull(departments.deletedAt)))
    .orderBy(asc(departments.name), asc(departments.id));
}

/**
 * Lists workspace shifts for dropdowns.
 */
export async function listShiftOptions(
  tenantId: string,
  executor: DbExecutor,
): Promise<ShiftOption[]> {
  return executor
    .select({
      id: shifts.id,
      name: shifts.name,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      timezone: shifts.timezone,
    })
    .from(shifts)
    .where(eq(shifts.tenantId, tenantId))
    .orderBy(asc(shifts.name), asc(shifts.id));
}

/**
 * Lists active workspace members selectable as assignees across Leads/Tasks.
 */
export async function listActiveMemberOptions(
  tenantId: string,
  executor: DbExecutor,
): Promise<MemberOption[]> {
  const rows = await executor
    .select({
      id: tenantMembers.id,
      userId: tenantMembers.userId,
      departmentId: tenantMembers.primaryDepartmentId,
      jobTitle: tenantMembers.jobTitle,
    })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.status, 'ACTIVE')));
  const enriched = await attachUsers(rows, 'userId', 'user');
  return enriched
    .map((row) => ({
      id: row.id,
      userId: row.userId,
      name: [row.user?.firstName, row.user?.lastName].filter(Boolean).join(' ') || null,
      email: row.user?.email ?? '',
      departmentId: row.departmentId ?? null,
      jobTitle: row.jobTitle ?? null,
    }))
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
}

/**
 * Resolves department names for a batch of department IDs.
 */
export async function resolveDepartmentNameMap(
  tenantId: string,
  ids: Array<string | null | undefined>,
  executor: DbExecutor,
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;
  const rows = await executor
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(and(eq(departments.tenantId, tenantId), inArray(departments.id, uniqueIds)));
  for (const row of rows) map.set(row.id, row.name);
  return map;
}

/**
 * Resolves shift names for a batch of shift IDs.
 */
export async function resolveShiftNameMap(
  tenantId: string,
  ids: Array<string | null | undefined>,
  executor: DbExecutor,
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;
  const rows = await executor
    .select({ id: shifts.id, name: shifts.name })
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), inArray(shifts.id, uniqueIds)));
  for (const row of rows) map.set(row.id, row.name);
  return map;
}
