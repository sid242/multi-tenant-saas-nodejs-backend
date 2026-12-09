import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';

import { platformStaff, tenantMembers, tenantTasks } from '@/db/schema';
import { primaryDbHandle, tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';

import {
  TASK_PERMISSION_KEYS,
  type PlatformTaskVisibility,
  type TaskVisibility,
} from './task.constants';

export type TaskRelationAction = 'read' | 'update' | 'delete' | 'assign' | 'comment';

function hasPerm(permissions: readonly string[], key: string): boolean {
  return permissions.includes('*') || permissions.includes(key);
}

export interface TenantVisibilityActor {
  tenantId: string;
  memberId: string;
  permissions: readonly string[];
  departmentIds?: readonly string[];
}

/**
 * Single SQL visibility condition used across list, calendar, summary, bulk, and detail queries.
 * Ensures unauthorized/hidden tasks are never fetched or leaked in counts.
 */
export function visibleTasksCondition(actor: TenantVisibilityActor): SQL {
  const canManage = hasPerm(actor.permissions, TASK_PERMISSION_KEYS.MANAGE);
  const canRead = canManage || hasPerm(actor.permissions, TASK_PERMISSION_KEYS.READ);
  if (!canRead) {
    return sql`FALSE`;
  }

  const isCreatorOrAssignee = or(
    eq(tenantTasks.createdByMemberId, actor.memberId),
    sql`EXISTS (SELECT 1 FROM "TaskAssignee" a WHERE a."tenantId" = ${actor.tenantId} AND a."taskId" = ${tenantTasks.id} AND a."memberId" = ${actor.memberId} AND a."removedAt" IS NULL)`,
  )!;

  if (canManage) {
    // If actor has scoped departmentIds, restrict DEPARTMENT tasks to those departments + WORKSPACE/creator/assignee
    if (actor.departmentIds && actor.departmentIds.length > 0) {
      return or(
        eq(tenantTasks.visibility, 'WORKSPACE'),
        eq(tenantTasks.visibility, 'PERSONAL'),
        inArray(tenantTasks.departmentId, [...actor.departmentIds]),
        isCreatorOrAssignee,
      )!;
    }
    return sql`TRUE`;
  }

  const deptVisible =
    actor.departmentIds && actor.departmentIds.length > 0
      ? and(
          eq(tenantTasks.visibility, 'DEPARTMENT'),
          inArray(tenantTasks.departmentId, [...actor.departmentIds]),
        )
      : sql`FALSE`;

  return or(eq(tenantTasks.visibility, 'WORKSPACE'), deptVisible, isCreatorOrAssignee)!;
}

/**
 * Evaluates permission AND relation rules for a tenant task (Section 8.2).
 */
export function canActOnTenantTask(params: {
  visibility: TaskVisibility;
  departmentId: string | null;
  createdByMemberId: string;
  actor: TenantVisibilityActor;
  isAssignee: boolean;
  action: TaskRelationAction;
}): boolean {
  const { visibility, departmentId, createdByMemberId, actor, isAssignee, action } = params;
  const canManage = hasPerm(actor.permissions, TASK_PERMISSION_KEYS.MANAGE);
  const isCreator = createdByMemberId === actor.memberId;

  const isVisible =
    canManage ||
    isCreator ||
    isAssignee ||
    visibility === 'WORKSPACE' ||
    (visibility === 'DEPARTMENT' &&
      Boolean(departmentId && actor.departmentIds?.includes(departmentId)));

  if (!isVisible) return false;

  switch (action) {
    case 'read':
      return canManage || hasPerm(actor.permissions, TASK_PERMISSION_KEYS.READ);
    case 'comment':
      return canManage || hasPerm(actor.permissions, TASK_PERMISSION_KEYS.COMMENT);
    case 'update':
      return (
        hasPerm(actor.permissions, TASK_PERMISSION_KEYS.UPDATE) &&
        (canManage || isCreator || isAssignee)
      );
    case 'delete':
      return hasPerm(actor.permissions, TASK_PERMISSION_KEYS.DELETE) && (canManage || isCreator);
    case 'assign':
      return hasPerm(actor.permissions, TASK_PERMISSION_KEYS.ASSIGN);
  }
}

/**
 * Evaluates permission AND relation rules for a platform task.
 */
export function canActOnPlatformTask(params: {
  visibility: PlatformTaskVisibility;
  createdByStaffId: string;
  actorStaffId: string;
  permissions: readonly string[];
  isAssignee: boolean;
  action: TaskRelationAction;
}): boolean {
  const { visibility, createdByStaffId, actorStaffId, permissions, isAssignee, action } = params;
  const canManage = hasPerm(permissions, TASK_PERMISSION_KEYS.MANAGE);
  const isCreator = createdByStaffId === actorStaffId;
  const isVisible = canManage || isCreator || isAssignee || visibility === 'PLATFORM';

  if (!isVisible) return false;

  switch (action) {
    case 'read':
      return canManage || hasPerm(permissions, TASK_PERMISSION_KEYS.READ);
    case 'comment':
      return canManage || hasPerm(permissions, TASK_PERMISSION_KEYS.COMMENT);
    case 'update':
      return (
        hasPerm(permissions, TASK_PERMISSION_KEYS.UPDATE) && (canManage || isCreator || isAssignee)
      );
    case 'delete':
      return hasPerm(permissions, TASK_PERMISSION_KEYS.DELETE) && (canManage || isCreator);
    case 'assign':
      return hasPerm(permissions, TASK_PERMISSION_KEYS.ASSIGN);
  }
}

/**
 * Validates that all candidate member IDs hold an ACTIVE membership in the target tenant.
 */
export async function validateTenantMemberAssignees(
  tenantId: string,
  memberIds: string[],
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(memberIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const rows = await tenantDb()
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        inArray(tenantMembers.id, uniqueIds),
        eq(tenantMembers.status, 'ACTIVE'),
      ),
    );

  const validSet = new Set(rows.map((r) => r.id));
  const invalid = uniqueIds.filter((id) => !validSet.has(id));
  if (invalid.length > 0) {
    throw AppError.badRequest(`Invalid or inactive tenant member(s): ${invalid.join(', ')}`);
  }

  return uniqueIds;
}

/**
 * Validates that all candidate staff IDs belong to ACTIVE platform staff.
 */
export async function validatePlatformStaffAssignees(staffIds: string[]): Promise<string[]> {
  const uniqueIds = Array.from(new Set(staffIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const rows = await primaryDbHandle()
    .select({ id: platformStaff.id })
    .from(platformStaff)
    .where(and(inArray(platformStaff.id, uniqueIds), eq(platformStaff.status, 'ACTIVE')));

  const validSet = new Set(rows.map((r) => r.id));
  const invalid = uniqueIds.filter((id) => !validSet.has(id));
  if (invalid.length > 0) {
    throw AppError.badRequest(`Invalid or inactive platform staff: ${invalid.join(', ')}`);
  }

  return uniqueIds;
}
