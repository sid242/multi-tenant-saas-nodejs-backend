import { tenantDb } from '@/db/tenancy/context';
import {
  listActiveMemberOptions,
  listDepartmentOptions,
  resolveDepartmentNameMap,
  validateOrgScope,
} from '@/db/tenancy/org-scope';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { enforceProposedResource } from '@/modules/access/pbac/context/pbac.resource-scope';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import {
  TASK_PERMISSION_KEYS,
  type TaskPriority,
  type TaskStatus,
  type TaskVisibility,
} from './task.constants';
import {
  assertValidStatusTransition,
  buildTaskCalendarEvents,
  validateTaskSchedule,
} from './tasks.domain';
import type {
  AssignTaskDto,
  BulkTaskAssignDto,
  BulkTaskDeleteDto,
  BulkTaskStatusDto,
  CalendarTasksQueryDto,
  CreateTaskCommentDto,
  CreateTaskDto,
  ListTasksQueryDto,
  RestoreTaskDto,
  UpdateTaskCommentDto,
  UpdateTaskDto,
  UpdateTaskScheduleDto,
  UpdateTaskStatusDto,
} from './tasks.dto';
import {
  canActOnTenantTask,
  validateTenantMemberAssignees,
  type TenantVisibilityActor,
} from './tasks.policy';
import { tenantTasksV11Repo } from './tenant-tasks-v11.repository';
import { tenantTasksRepo } from './tenant-tasks.repository';

export interface TenantTaskActor extends TenantVisibilityActor {
  userId: string;
  impersonatorUserId?: string | null;
  requestId?: string | null;
}

function versionConflictError(currentTask: unknown): AppError {
  return new AppError(
    409,
    'Task was modified by another user. Please refresh and retry.',
    'VERSION_CONFLICT',
    { currentTask },
  );
}

async function enrichTasksWithDetails<T extends { id: string; departmentId: string | null }>(
  tenantId: string,
  tasks: T[],
) {
  if (tasks.length === 0) return [];
  const [assigneesMap, deptNameMap] = await Promise.all([
    tenantTasksRepo.findAssigneesMap(
      tenantId,
      tasks.map((t) => t.id),
    ),
    resolveDepartmentNameMap(
      tenantId,
      tasks.map((t) => t.departmentId),
      tenantDb(),
    ),
  ]);
  return tasks.map((t) => ({
    ...t,
    departmentName: t.departmentId ? (deptNameMap.get(t.departmentId) ?? null) : null,
    assignees: assigneesMap.get(t.id) ?? [],
  }));
}

export async function getTenantTaskFormOptions(tenantId: string) {
  const executor = tenantDb();
  const [departments, members] = await Promise.all([
    listDepartmentOptions(tenantId, executor),
    listActiveMemberOptions(tenantId, executor),
  ]);
  return { departments, members };
}

export async function listTenantTasks(query: ListTasksQueryDto, actor: TenantTaskActor) {
  const { items, total } = await tenantTasksRepo.list(actor, query);
  const enriched = await enrichTasksWithDetails(actor.tenantId, items);
  return {
    items: enriched,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getTenantTaskById(taskId: string, actor: TenantTaskActor) {
  const task = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!task) throw AppError.notFound('Task not found');

  const [enriched] = await enrichTasksWithDetails(actor.tenantId, [task]);
  return enriched!;
}

export async function createTenantTask(dto: CreateTaskDto, actor: TenantTaskActor) {
  validateTaskSchedule({
    isAllDay: dto.isAllDay,
    startDate: dto.startDate,
    dueDate: dto.dueDate,
    startsAt: dto.startsAt,
    endsAt: dto.endsAt,
    timezone: dto.timezone,
  });

  let resolvedDepartmentId = dto.departmentId ?? null;
  if (dto.visibility === 'DEPARTMENT') {
    if (!resolvedDepartmentId) {
      resolvedDepartmentId = actor.departmentIds?.[0] ?? null;
    }
    if (!resolvedDepartmentId) {
      throw AppError.badRequest('Department is required for department-visible tasks');
    }
  }
  if (resolvedDepartmentId) {
    await validateOrgScope(actor.tenantId, { departmentId: resolvedDepartmentId }, tenantDb());
  }

  const assigneeMemberIds: string[] = [];
  if (dto.primaryAssigneeMemberId) assigneeMemberIds.push(dto.primaryAssigneeMemberId);
  if (dto.collaboratorMemberIds?.length) assigneeMemberIds.push(...dto.collaboratorMemberIds);

  if (assigneeMemberIds.length > 0) {
    if (
      !actor.permissions.includes('*') &&
      !actor.permissions.includes(TASK_PERMISSION_KEYS.MANAGE) &&
      !actor.permissions.includes(TASK_PERMISSION_KEYS.ASSIGN)
    ) {
      throw AppError.forbidden('You do not have permission to assign tasks');
    }
    await validateTenantMemberAssignees(actor.tenantId, assigneeMemberIds);
  }

  const created = await withTenantTransaction(actor.tenantId, async (tx) => {
    const task = await tenantTasksRepo.create(
      {
        tenantId: actor.tenantId,
        title: dto.title,
        description: dto.description ?? null,
        status: dto.status,
        priority: dto.priority,
        visibility: dto.visibility,
        departmentId: resolvedDepartmentId,
        isAllDay: dto.isAllDay,
        startDate: dto.startDate ?? null,
        dueDate: dto.dueDate ?? null,
        startsAt: dto.startsAt ?? null,
        endsAt: dto.endsAt ?? null,
        timezone: dto.timezone ?? null,
        estimatedMinutes: dto.estimatedMinutes ?? null,
        createdByMemberId: actor.memberId,
        updatedByMemberId: actor.memberId,
        completedAt: dto.status === 'COMPLETED' ? new Date() : null,
        completedByMemberId: dto.status === 'COMPLETED' ? actor.memberId : null,
      },
      tx,
    );

    if (dto.primaryAssigneeMemberId) {
      await tenantTasksRepo.upsertAssignee(
        {
          tenantId: actor.tenantId,
          taskId: task.id,
          memberId: dto.primaryAssigneeMemberId,
          role: 'PRIMARY',
          assignedByMemberId: actor.memberId,
        },
        tx,
      );
    }

    for (const collabMemberId of dto.collaboratorMemberIds ?? []) {
      if (collabMemberId === dto.primaryAssigneeMemberId) continue;
      await tenantTasksRepo.upsertAssignee(
        {
          tenantId: actor.tenantId,
          taskId: task.id,
          memberId: collabMemberId,
          role: 'COLLABORATOR',
          assignedByMemberId: actor.memberId,
        },
        tx,
      );
    }

    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId: task.id,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType: 'TASK_CREATED',
        newValue: { title: task.title, status: task.status, priority: task.priority },
        requestId: actor.requestId,
      },
      tx,
    );

    if (assigneeMemberIds.length > 0) {
      await tenantTasksRepo.emitOutbox(
        {
          tenantId: actor.tenantId,
          eventType: 'task.assigned',
          taskId: task.id,
          payload: {
            actorMemberId: actor.memberId,
            actorUserId: actor.userId,
            recipientMemberIds: Array.from(new Set(assigneeMemberIds)),
            title: task.title,
          },
        },
        tx,
      );
    }

    return task;
  });

  await logSecurityEvent({
    tenantId: actor.tenantId,
    userId: actor.userId,
    action: 'TASK.CREATED',
    entityType: 'Task',
    entityId: created.id,
    metadata: { title: created.title },
  }).catch(() => undefined);

  const [enriched] = await enrichTasksWithDetails(actor.tenantId, [created]);
  return enriched!;
}

export async function updateTenantTask(taskId: string, dto: UpdateTaskDto, actor: TenantTaskActor) {
  const existing = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: existing.visibility as TaskVisibility,
      departmentId: existing.departmentId,
      createdByMemberId: existing.createdByMemberId,
      actor,
      isAssignee,
      action: 'update',
    })
  ) {
    throw AppError.forbidden('You do not have permission to update this task');
  }

  if (dto.status && dto.status !== existing.status) {
    assertValidStatusTransition(existing.status as TaskStatus, dto.status);
  }

  const nextVisibility = (dto.visibility ?? existing.visibility) as TaskVisibility;
  let nextDepartmentId = dto.departmentId !== undefined ? dto.departmentId : existing.departmentId;
  if (nextVisibility === 'DEPARTMENT') {
    if (!nextDepartmentId) {
      nextDepartmentId = actor.departmentIds?.[0] ?? null;
    }
    if (!nextDepartmentId) {
      throw AppError.badRequest('Department is required for department-visible tasks');
    }
  } else if (dto.visibility !== undefined && dto.departmentId === undefined) {
    nextDepartmentId = null;
  }
  if (nextDepartmentId) {
    await validateOrgScope(actor.tenantId, { departmentId: nextDepartmentId }, tenantDb());
  }

  const nextIsAllDay = dto.isAllDay ?? existing.isAllDay;
  validateTaskSchedule({
    isAllDay: nextIsAllDay,
    startDate: dto.startDate !== undefined ? dto.startDate : existing.startDate,
    dueDate: dto.dueDate !== undefined ? dto.dueDate : existing.dueDate,
    startsAt: dto.startsAt !== undefined ? dto.startsAt : existing.startsAt,
    endsAt: dto.endsAt !== undefined ? dto.endsAt : existing.endsAt,
    timezone: dto.timezone !== undefined ? dto.timezone : existing.timezone,
  });

  const updated = await withTenantTransaction(actor.tenantId, async (tx) => {
    const patch: Parameters<typeof tenantTasksRepo.updateWithVersion>[3] = {
      updatedByMemberId: actor.memberId,
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
      ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
      ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
      ...(dto.departmentId !== undefined || dto.visibility !== undefined
        ? { departmentId: nextDepartmentId }
        : {}),
      ...(dto.isAllDay !== undefined ? { isAllDay: dto.isAllDay } : {}),
      ...(dto.startDate !== undefined ? { startDate: dto.startDate } : {}),
      ...(dto.dueDate !== undefined ? { dueDate: dto.dueDate } : {}),
      ...(dto.startsAt !== undefined ? { startsAt: dto.startsAt } : {}),
      ...(dto.endsAt !== undefined ? { endsAt: dto.endsAt } : {}),
      ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
      ...(dto.estimatedMinutes !== undefined ? { estimatedMinutes: dto.estimatedMinutes } : {}),
    };

    if (dto.status === 'COMPLETED' && existing.status !== 'COMPLETED') {
      patch.completedAt = new Date();
      patch.completedByMemberId = actor.memberId;
      await tenantTasksV11Repo.cancelPendingRemindersForTask(actor.tenantId, taskId, tx);
    } else if (dto.status === 'CANCELLED' && existing.status !== 'CANCELLED') {
      await tenantTasksV11Repo.cancelPendingRemindersForTask(actor.tenantId, taskId, tx);
    } else if (
      dto.status &&
      dto.status !== 'COMPLETED' &&
      (existing.status === 'COMPLETED' || existing.status === 'CANCELLED')
    ) {
      patch.completedAt = null;
      patch.completedByMemberId = null;
    }

    if (
      dto.startDate !== undefined ||
      dto.dueDate !== undefined ||
      dto.startsAt !== undefined ||
      dto.endsAt !== undefined
    ) {
      await tenantTasksV11Repo.cancelPendingRemindersForTask(actor.tenantId, taskId, tx);
    }

    await enforceProposedResource('tasks', { ...existing, ...patch });
    const row = await tenantTasksRepo.updateWithVersion(
      actor.tenantId,
      taskId,
      dto.version,
      patch,
      false,
      tx,
    );
    if (!row) {
      const current = await tenantTasksRepo.findVisibleById(actor, taskId, false, tx);
      throw versionConflictError(current);
    }

    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType:
          dto.status === 'COMPLETED' && existing.status !== 'COMPLETED'
            ? 'TASK_COMPLETED'
            : dto.status &&
                dto.status !== existing.status &&
                (existing.status === 'COMPLETED' || existing.status === 'CANCELLED')
              ? 'TASK_REOPENED'
              : 'TASK_UPDATED',
        oldValue: {
          status: existing.status,
          priority: existing.priority,
          dueDate: existing.dueDate,
        },
        newValue: { status: row.status, priority: row.priority, dueDate: row.dueDate },
        requestId: actor.requestId,
      },
      tx,
    );

    if (dto.status && dto.status !== existing.status) {
      const eventType =
        dto.status === 'COMPLETED'
          ? 'task.completed'
          : existing.status === 'COMPLETED' || existing.status === 'CANCELLED'
            ? 'task.reopened'
            : 'task.status_changed';
      await tenantTasksRepo.emitOutbox(
        {
          tenantId: actor.tenantId,
          eventType,
          taskId,
          payload: {
            actorMemberId: actor.memberId,
            actorUserId: actor.userId,
            status: row.status,
            title: row.title,
          },
        },
        tx,
      );
    }

    if (
      dto.startDate !== undefined ||
      dto.dueDate !== undefined ||
      dto.startsAt !== undefined ||
      dto.endsAt !== undefined
    ) {
      await tenantTasksRepo.emitOutbox(
        {
          tenantId: actor.tenantId,
          eventType: 'task.schedule_changed',
          taskId,
          payload: {
            actorMemberId: actor.memberId,
            actorUserId: actor.userId,
            title: row.title,
          },
        },
        tx,
      );
    }

    return row;
  });

  const [enriched] = await enrichTasksWithDetails(actor.tenantId, [updated]);
  return enriched!;
}

export async function changeTenantTaskStatus(
  taskId: string,
  dto: UpdateTaskStatusDto,
  actor: TenantTaskActor,
) {
  return updateTenantTask(taskId, { status: dto.status, version: dto.version }, actor);
}

export async function updateTenantTaskSchedule(
  taskId: string,
  dto: UpdateTaskScheduleDto,
  actor: TenantTaskActor,
) {
  return updateTenantTask(taskId, dto, actor);
}

export async function deleteTenantTask(taskId: string, actor: TenantTaskActor) {
  const existing = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: existing.visibility as TaskVisibility,
      departmentId: existing.departmentId,
      createdByMemberId: existing.createdByMemberId,
      actor,
      isAssignee,
      action: 'delete',
    })
  ) {
    throw AppError.forbidden('You do not have permission to delete this task');
  }

  await withTenantTransaction(actor.tenantId, async (tx) => {
    await tenantTasksV11Repo.cancelPendingRemindersForTask(actor.tenantId, taskId, tx);
    await tenantTasksRepo.softDelete(actor.tenantId, taskId, actor.memberId, tx);
    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType: 'TASK_DELETED',
        requestId: actor.requestId,
      },
      tx,
    );
  });

  await logSecurityEvent({
    tenantId: actor.tenantId,
    userId: actor.userId,
    action: 'TASK.DELETED',
    entityType: 'Task',
    entityId: taskId,
  }).catch(() => undefined);

  return { deleted: true, id: taskId };
}

export async function restoreTenantTask(
  taskId: string,
  dto: RestoreTaskDto,
  actor: TenantTaskActor,
) {
  const existing = await tenantTasksRepo.findVisibleById(actor, taskId, true);
  if (!existing || !existing.deletedAt) throw AppError.notFound('Deleted task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: existing.visibility as TaskVisibility,
      departmentId: existing.departmentId,
      createdByMemberId: existing.createdByMemberId,
      actor,
      isAssignee,
      action: 'delete',
    })
  ) {
    throw AppError.forbidden('You do not have permission to restore this task');
  }

  const restored = await withTenantTransaction(actor.tenantId, async (tx) => {
    const row = await tenantTasksRepo.updateWithVersion(
      actor.tenantId,
      taskId,
      dto.version,
      { deletedAt: null, updatedByMemberId: actor.memberId },
      true,
      tx,
    );
    if (!row) {
      const current = await tenantTasksRepo.findVisibleById(actor, taskId, true, tx);
      throw versionConflictError(current);
    }
    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType: 'TASK_RESTORED',
        requestId: actor.requestId,
      },
      tx,
    );
    return row;
  });

  const [enriched] = await enrichTasksWithDetails(actor.tenantId, [restored]);
  return enriched!;
}

export async function duplicateTenantTask(taskId: string, actor: TenantTaskActor) {
  const existing = await tenantTasksRepo.findVisibleById(actor, taskId, false, tenantDb(), 'read');
  if (!existing) throw AppError.notFound('Task not found');

  return createTenantTask(
    {
      title: `${existing.title} (Copy)`.slice(0, 200),
      description: existing.description,
      status: 'TODO',
      priority: existing.priority as TaskPriority,
      visibility: existing.visibility as TaskVisibility,
      departmentId: existing.departmentId,
      isAllDay: existing.isAllDay,
      startDate: existing.startDate,
      dueDate: existing.dueDate,
      startsAt: existing.startsAt,
      endsAt: existing.endsAt,
      timezone: existing.timezone,
      estimatedMinutes: existing.estimatedMinutes,
    },
    actor,
  );
}

export async function assignTenantTask(taskId: string, dto: AssignTaskDto, actor: TenantTaskActor) {
  const existing = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: existing.visibility as TaskVisibility,
      departmentId: existing.departmentId,
      createdByMemberId: existing.createdByMemberId,
      actor,
      isAssignee,
      action: 'assign',
    })
  ) {
    throw AppError.forbidden('You do not have permission to assign this task');
  }

  await validateTenantMemberAssignees(actor.tenantId, [dto.memberId]);

  await withTenantTransaction(actor.tenantId, async (tx) => {
    await tenantTasksRepo.upsertAssignee(
      {
        tenantId: actor.tenantId,
        taskId,
        memberId: dto.memberId,
        role: dto.role,
        assignedByMemberId: actor.memberId,
      },
      tx,
    );
    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType: 'TASK_ASSIGNED',
        newValue: { memberId: dto.memberId, role: dto.role },
        requestId: actor.requestId,
      },
      tx,
    );
    await tenantTasksRepo.emitOutbox(
      {
        tenantId: actor.tenantId,
        eventType: 'task.assigned',
        taskId,
        payload: {
          actorMemberId: actor.memberId,
          actorUserId: actor.userId,
          recipientMemberIds: [dto.memberId],
          title: existing.title,
        },
      },
      tx,
    );
  });

  const assigneesMap = await tenantTasksRepo.findAssigneesMap(actor.tenantId, [taskId]);
  return { taskId, assignees: assigneesMap.get(taskId) ?? [] };
}

export async function unassignTenantTask(taskId: string, memberId: string, actor: TenantTaskActor) {
  const existing = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: existing.visibility as TaskVisibility,
      departmentId: existing.departmentId,
      createdByMemberId: existing.createdByMemberId,
      actor,
      isAssignee,
      action: 'assign',
    })
  ) {
    throw AppError.forbidden('You do not have permission to unassign this task');
  }

  await withTenantTransaction(actor.tenantId, async (tx) => {
    const removed = await tenantTasksRepo.removeAssignee(actor.tenantId, taskId, memberId, tx);
    if (removed) {
      await tenantTasksRepo.recordActivity(
        {
          tenantId: actor.tenantId,
          taskId,
          actorMemberId: actor.memberId,
          impersonatorUserId: actor.impersonatorUserId,
          eventType: 'TASK_UNASSIGNED',
          oldValue: { memberId },
          requestId: actor.requestId,
        },
        tx,
      );
      await tenantTasksRepo.emitOutbox(
        {
          tenantId: actor.tenantId,
          eventType: 'task.unassigned',
          taskId,
          payload: {
            actorMemberId: actor.memberId,
            actorUserId: actor.userId,
            recipientMemberIds: [memberId],
            title: existing.title,
          },
        },
        tx,
      );
    }
  });

  const assigneesMap = await tenantTasksRepo.findAssigneesMap(actor.tenantId, [taskId]);
  return { taskId, assignees: assigneesMap.get(taskId) ?? [] };
}

export async function bulkUpdateTenantTaskStatus(dto: BulkTaskStatusDto, actor: TenantTaskActor) {
  const results: Array<{ taskId: string; success: boolean; error?: string }> = [];
  for (const item of dto.items) {
    try {
      await updateTenantTask(item.taskId, { status: dto.status, version: item.version }, actor);
      results.push({ taskId: item.taskId, success: true });
    } catch (err: unknown) {
      results.push({
        taskId: item.taskId,
        success: false,
        error: err instanceof Error ? err.message : 'Failed to update task',
      });
    }
  }
  return { results };
}

export async function bulkAssignTenantTasks(dto: BulkTaskAssignDto, actor: TenantTaskActor) {
  await validateTenantMemberAssignees(actor.tenantId, [dto.memberId]);
  const results: Array<{ taskId: string; success: boolean; error?: string }> = [];
  for (const taskId of dto.taskIds) {
    try {
      await assignTenantTask(taskId, { memberId: dto.memberId, role: dto.role }, actor);
      results.push({ taskId, success: true });
    } catch (err: unknown) {
      results.push({
        taskId,
        success: false,
        error: err instanceof Error ? err.message : 'Failed to assign task',
      });
    }
  }
  return { results };
}

export async function bulkDeleteTenantTasks(dto: BulkTaskDeleteDto, actor: TenantTaskActor) {
  const results: Array<{ taskId: string; success: boolean; error?: string }> = [];
  for (const taskId of Array.from(new Set(dto.taskIds))) {
    try {
      await deleteTenantTask(taskId, actor);
      results.push({ taskId, success: true });
    } catch (err: unknown) {
      results.push({
        taskId,
        success: false,
        error: err instanceof Error ? err.message : 'Failed to delete task',
      });
    }
  }
  return { results };
}

export async function getTenantTaskCalendar(query: CalendarTasksQueryDto, actor: TenantTaskActor) {
  const tasks = await tenantTasksRepo.listForCalendar(actor, query);
  const assigneesMap = await tenantTasksRepo.findAssigneesMap(
    actor.tenantId,
    tasks.slice(0, 500).map((t) => t.id),
  );
  return buildTaskCalendarEvents(tasks, assigneesMap);
}

export async function getTenantTaskSummary(actor: TenantTaskActor) {
  return tenantTasksRepo.getSummary(actor);
}

export async function listTenantTaskActivity(taskId: string, actor: TenantTaskActor) {
  await getTenantTaskById(taskId, actor);
  return tenantTasksRepo.listActivity(actor.tenantId, taskId);
}

export async function listTenantTaskComments(taskId: string, actor: TenantTaskActor) {
  await getTenantTaskById(taskId, actor);
  return tenantTasksRepo.listComments(actor.tenantId, taskId);
}

export async function addTenantTaskComment(
  taskId: string,
  dto: CreateTaskCommentDto,
  actor: TenantTaskActor,
) {
  const task = await tenantTasksRepo.findVisibleById(actor, taskId);
  if (!task) throw AppError.notFound('Task not found');

  const isAssignee = await tenantTasksRepo.isMemberAssigned(actor.tenantId, taskId, actor.memberId);
  if (
    !canActOnTenantTask({
      visibility: task.visibility as TaskVisibility,
      departmentId: task.departmentId,
      createdByMemberId: task.createdByMemberId,
      actor,
      isAssignee,
      action: 'comment',
    })
  ) {
    throw AppError.forbidden('You do not have permission to comment on this task');
  }

  return withTenantTransaction(actor.tenantId, async (tx) => {
    const comment = await tenantTasksRepo.createComment(
      {
        tenantId: actor.tenantId,
        taskId,
        authorMemberId: actor.memberId,
        body: dto.body,
      },
      tx,
    );
    await tenantTasksRepo.recordActivity(
      {
        tenantId: actor.tenantId,
        taskId,
        actorMemberId: actor.memberId,
        impersonatorUserId: actor.impersonatorUserId,
        eventType: 'TASK_COMMENT_ADDED',
        newValue: { commentId: comment.id },
        requestId: actor.requestId,
      },
      tx,
    );
    await tenantTasksRepo.emitOutbox(
      {
        tenantId: actor.tenantId,
        eventType: 'task.commented',
        taskId,
        payload: {
          actorMemberId: actor.memberId,
          actorUserId: actor.userId,
          commentId: comment.id,
          title: task.title,
        },
      },
      tx,
    );
    return comment;
  });
}

export async function updateTenantTaskComment(
  taskId: string,
  commentId: string,
  dto: UpdateTaskCommentDto,
  actor: TenantTaskActor,
) {
  await getTenantTaskById(taskId, actor);
  const existing = await tenantTasksRepo.findCommentById(actor.tenantId, taskId, commentId);
  if (!existing) throw AppError.notFound('Comment not found');

  const canManage =
    actor.permissions.includes('*') || actor.permissions.includes(TASK_PERMISSION_KEYS.MANAGE);
  if (existing.authorMemberId !== actor.memberId && !canManage) {
    throw AppError.forbidden('Only the comment author can edit this comment');
  }

  return withTenantTransaction(actor.tenantId, async (tx) => {
    const updated = await tenantTasksRepo.updateComment(
      actor.tenantId,
      taskId,
      commentId,
      dto.body,
      tx,
    );
    if (!updated) throw AppError.notFound('Comment not found');
    return updated;
  });
}

export async function deleteTenantTaskComment(
  taskId: string,
  commentId: string,
  actor: TenantTaskActor,
) {
  await getTenantTaskById(taskId, actor);
  const existing = await tenantTasksRepo.findCommentById(actor.tenantId, taskId, commentId);
  if (!existing) throw AppError.notFound('Comment not found');

  const canManage =
    actor.permissions.includes('*') || actor.permissions.includes(TASK_PERMISSION_KEYS.MANAGE);
  if (existing.authorMemberId !== actor.memberId && !canManage) {
    throw AppError.forbidden('Only the comment author can delete this comment');
  }

  await withTenantTransaction(actor.tenantId, (tx) =>
    tenantTasksRepo.softDeleteComment(actor.tenantId, taskId, commentId, tx),
  );
  return { deleted: true, id: commentId };
}
