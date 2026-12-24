import { withPlatformTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import {
  TASK_PERMISSION_KEYS,
  type PlatformTaskVisibility,
  type TaskPriority,
  type TaskStatus,
} from '@/modules/tasks/task.constants';
import {
  assertValidStatusTransition,
  buildTaskCalendarEvents,
  validateTaskSchedule,
} from '@/modules/tasks/tasks.domain';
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
} from '@/modules/tasks/tasks.dto';
import { canActOnPlatformTask, validatePlatformStaffAssignees } from '@/modules/tasks/tasks.policy';

import { platformTasksRepo } from './platform-tasks.repository';

export interface PlatformTaskActor {
  staffId: string;
  permissions: readonly string[];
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

export async function listPlatformTasks(query: ListTasksQueryDto, actor: PlatformTaskActor) {
  const { items, total } = await platformTasksRepo.list(query, actor.staffId, actor.permissions);
  const assigneesMap = await platformTasksRepo.findAssigneesMap(items.map((t) => t.id));
  return {
    items: items.map((t) => ({ ...t, assignees: assigneesMap.get(t.id) ?? [] })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getPlatformTaskById(taskId: string, actor: PlatformTaskActor) {
  const task = await platformTasksRepo.findVisibleById(taskId, actor.staffId, actor.permissions);
  if (!task) throw AppError.notFound('Task not found');

  const assigneesMap = await platformTasksRepo.findAssigneesMap([task.id]);
  return { ...task, assignees: assigneesMap.get(task.id) ?? [] };
}

export async function createPlatformTask(dto: CreateTaskDto, actor: PlatformTaskActor) {
  validateTaskSchedule({
    isAllDay: dto.isAllDay,
    startDate: dto.startDate,
    dueDate: dto.dueDate,
    startsAt: dto.startsAt,
    endsAt: dto.endsAt,
    timezone: dto.timezone,
  });

  const assigneeIds: string[] = [];
  if (dto.primaryAssigneeMemberId) assigneeIds.push(dto.primaryAssigneeMemberId);
  if (dto.collaboratorMemberIds?.length) assigneeIds.push(...dto.collaboratorMemberIds);

  if (assigneeIds.length > 0) {
    if (
      !actor.permissions.includes('*') &&
      !actor.permissions.includes(TASK_PERMISSION_KEYS.MANAGE) &&
      !actor.permissions.includes(TASK_PERMISSION_KEYS.ASSIGN)
    ) {
      throw AppError.forbidden('You do not have permission to assign tasks');
    }
    await validatePlatformStaffAssignees(assigneeIds);
  }

  const visibility: PlatformTaskVisibility =
    dto.visibility === 'PERSONAL' ? 'PERSONAL' : 'PLATFORM';

  const created = await withPlatformTransaction(async (tx) => {
    const task = await platformTasksRepo.create(
      {
        title: dto.title,
        description: dto.description ?? null,
        status: dto.status,
        priority: dto.priority,
        visibility,
        isAllDay: dto.isAllDay,
        startDate: dto.startDate ?? null,
        dueDate: dto.dueDate ?? null,
        startsAt: dto.startsAt ?? null,
        endsAt: dto.endsAt ?? null,
        timezone: dto.timezone ?? null,
        estimatedMinutes: dto.estimatedMinutes ?? null,
        createdByStaffId: actor.staffId,
        updatedByStaffId: actor.staffId,
        completedAt: dto.status === 'COMPLETED' ? new Date() : null,
        completedByStaffId: dto.status === 'COMPLETED' ? actor.staffId : null,
      },
      tx,
    );

    if (dto.primaryAssigneeMemberId) {
      await platformTasksRepo.upsertAssignee(
        {
          taskId: task.id,
          staffId: dto.primaryAssigneeMemberId,
          role: 'PRIMARY',
          assignedByStaffId: actor.staffId,
        },
        tx,
      );
    }

    for (const collabId of dto.collaboratorMemberIds ?? []) {
      if (collabId === dto.primaryAssigneeMemberId) continue;
      await platformTasksRepo.upsertAssignee(
        {
          taskId: task.id,
          staffId: collabId,
          role: 'COLLABORATOR',
          assignedByStaffId: actor.staffId,
        },
        tx,
      );
    }

    await platformTasksRepo.recordActivity(
      {
        taskId: task.id,
        actorStaffId: actor.staffId,
        eventType: 'TASK_CREATED',
        newValue: { title: task.title, status: task.status, priority: task.priority },
        requestId: actor.requestId,
      },
      tx,
    );

    if (assigneeIds.length > 0) {
      await platformTasksRepo.emitOutbox(
        {
          eventType: 'task.assigned',
          taskId: task.id,
          payload: {
            actorStaffId: actor.staffId,
            recipientStaffIds: Array.from(new Set(assigneeIds)),
            title: task.title,
          },
        },
        tx,
      );
    }

    return task;
  });

  const assigneesMap = await platformTasksRepo.findAssigneesMap([created.id]);
  return { ...created, assignees: assigneesMap.get(created.id) ?? [] };
}

export async function updatePlatformTask(
  taskId: string,
  dto: UpdateTaskDto,
  actor: PlatformTaskActor,
) {
  const existing = await platformTasksRepo.findVisibleById(
    taskId,
    actor.staffId,
    actor.permissions,
  );
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await platformTasksRepo.isStaffAssigned(taskId, actor.staffId);
  if (
    !canActOnPlatformTask({
      visibility: existing.visibility as PlatformTaskVisibility,
      createdByStaffId: existing.createdByStaffId,
      actorStaffId: actor.staffId,
      permissions: actor.permissions,
      isAssignee,
      action: 'update',
    })
  ) {
    throw AppError.forbidden('You do not have permission to update this task');
  }

  if (dto.status && dto.status !== existing.status) {
    assertValidStatusTransition(existing.status as TaskStatus, dto.status);
  }

  validateTaskSchedule({
    isAllDay: dto.isAllDay ?? existing.isAllDay,
    startDate: dto.startDate !== undefined ? dto.startDate : existing.startDate,
    dueDate: dto.dueDate !== undefined ? dto.dueDate : existing.dueDate,
    startsAt: dto.startsAt !== undefined ? dto.startsAt : existing.startsAt,
    endsAt: dto.endsAt !== undefined ? dto.endsAt : existing.endsAt,
    timezone: dto.timezone !== undefined ? dto.timezone : existing.timezone,
  });

  const updated = await withPlatformTransaction(async (tx) => {
    const patch: Parameters<typeof platformTasksRepo.updateWithVersion>[2] = {
      updatedByStaffId: actor.staffId,
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
      ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
      ...(dto.visibility !== undefined
        ? { visibility: dto.visibility === 'PERSONAL' ? 'PERSONAL' : 'PLATFORM' }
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
      patch.completedByStaffId = actor.staffId;
    } else if (
      dto.status &&
      dto.status !== 'COMPLETED' &&
      (existing.status === 'COMPLETED' || existing.status === 'CANCELLED')
    ) {
      patch.completedAt = null;
      patch.completedByStaffId = null;
    }

    const row = await platformTasksRepo.updateWithVersion(taskId, dto.version, patch, false, tx);
    if (!row) {
      const current = await platformTasksRepo.findVisibleById(
        taskId,
        actor.staffId,
        actor.permissions,
        false,
        tx,
      );
      throw versionConflictError(current);
    }

    await platformTasksRepo.recordActivity(
      {
        taskId,
        actorStaffId: actor.staffId,
        eventType: 'TASK_UPDATED',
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
      await platformTasksRepo.emitOutbox(
        {
          eventType:
            dto.status === 'COMPLETED'
              ? 'task.completed'
              : existing.status === 'COMPLETED' || existing.status === 'CANCELLED'
                ? 'task.reopened'
                : 'task.status_changed',
          taskId,
          payload: { actorStaffId: actor.staffId, status: row.status, title: row.title },
        },
        tx,
      );
    }

    return row;
  });

  const assigneesMap = await platformTasksRepo.findAssigneesMap([updated.id]);
  return { ...updated, assignees: assigneesMap.get(updated.id) ?? [] };
}

export async function changePlatformTaskStatus(
  taskId: string,
  dto: UpdateTaskStatusDto,
  actor: PlatformTaskActor,
) {
  return updatePlatformTask(taskId, { status: dto.status, version: dto.version }, actor);
}

export async function updatePlatformTaskSchedule(
  taskId: string,
  dto: UpdateTaskScheduleDto,
  actor: PlatformTaskActor,
) {
  return updatePlatformTask(taskId, dto, actor);
}

export async function deletePlatformTask(taskId: string, actor: PlatformTaskActor) {
  const existing = await platformTasksRepo.findVisibleById(
    taskId,
    actor.staffId,
    actor.permissions,
  );
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await platformTasksRepo.isStaffAssigned(taskId, actor.staffId);
  if (
    !canActOnPlatformTask({
      visibility: existing.visibility as PlatformTaskVisibility,
      createdByStaffId: existing.createdByStaffId,
      actorStaffId: actor.staffId,
      permissions: actor.permissions,
      isAssignee,
      action: 'delete',
    })
  ) {
    throw AppError.forbidden('You do not have permission to delete this task');
  }

  await withPlatformTransaction(async (tx) => {
    await platformTasksRepo.softDelete(taskId, actor.staffId, tx);
    await platformTasksRepo.recordActivity(
      {
        taskId,
        actorStaffId: actor.staffId,
        eventType: 'TASK_DELETED',
        requestId: actor.requestId,
      },
      tx,
    );
  });

  return { deleted: true, id: taskId };
}

export async function restorePlatformTask(
  taskId: string,
  dto: RestoreTaskDto,
  actor: PlatformTaskActor,
) {
  const existing = await platformTasksRepo.findVisibleById(
    taskId,
    actor.staffId,
    actor.permissions,
    true,
  );
  if (!existing || !existing.deletedAt) throw AppError.notFound('Deleted task not found');

  const isAssignee = await platformTasksRepo.isStaffAssigned(taskId, actor.staffId);
  if (
    !canActOnPlatformTask({
      visibility: existing.visibility as PlatformTaskVisibility,
      createdByStaffId: existing.createdByStaffId,
      actorStaffId: actor.staffId,
      permissions: actor.permissions,
      isAssignee,
      action: 'delete',
    })
  ) {
    throw AppError.forbidden('You do not have permission to restore this task');
  }

  const restored = await withPlatformTransaction(async (tx) => {
    const row = await platformTasksRepo.updateWithVersion(
      taskId,
      dto.version,
      { deletedAt: null, updatedByStaffId: actor.staffId },
      true,
      tx,
    );
    if (!row) {
      const current = await platformTasksRepo.findVisibleById(
        taskId,
        actor.staffId,
        actor.permissions,
        true,
        tx,
      );
      throw versionConflictError(current);
    }
    await platformTasksRepo.recordActivity(
      {
        taskId,
        actorStaffId: actor.staffId,
        eventType: 'TASK_RESTORED',
        requestId: actor.requestId,
      },
      tx,
    );
    return row;
  });

  const assigneesMap = await platformTasksRepo.findAssigneesMap([restored.id]);
  return { ...restored, assignees: assigneesMap.get(restored.id) ?? [] };
}

export async function duplicatePlatformTask(taskId: string, actor: PlatformTaskActor) {
  const existing = await platformTasksRepo.findVisibleById(
    taskId,
    actor.staffId,
    actor.permissions,
  );
  if (!existing) throw AppError.notFound('Task not found');

  return createPlatformTask(
    {
      title: `${existing.title} (Copy)`.slice(0, 200),
      description: existing.description,
      status: 'TODO',
      priority: existing.priority as TaskPriority,
      visibility: existing.visibility === 'PERSONAL' ? 'PERSONAL' : 'WORKSPACE',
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

export async function assignPlatformTask(
  taskId: string,
  dto: AssignTaskDto,
  actor: PlatformTaskActor,
) {
  const existing = await platformTasksRepo.findVisibleById(
    taskId,
    actor.staffId,
    actor.permissions,
  );
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await platformTasksRepo.isStaffAssigned(taskId, actor.staffId);
  if (
    !canActOnPlatformTask({
      visibility: existing.visibility as PlatformTaskVisibility,
      createdByStaffId: existing.createdByStaffId,
      actorStaffId: actor.staffId,
      permissions: actor.permissions,
      isAssignee,
      action: 'assign',
    })
  ) {
    throw AppError.forbidden('You do not have permission to assign this task');
  }

  await validatePlatformStaffAssignees([dto.memberId]);

  await withPlatformTransaction(async (tx) => {
    await platformTasksRepo.upsertAssignee(
      {
        taskId,
        staffId: dto.memberId,
        role: dto.role,
        assignedByStaffId: actor.staffId,
      },
      tx,
    );
    await platformTasksRepo.recordActivity(
      {
        taskId,
        actorStaffId: actor.staffId,
        eventType: 'TASK_ASSIGNED',
        newValue: { staffId: dto.memberId, role: dto.role },
        requestId: actor.requestId,
      },
      tx,
    );
    await platformTasksRepo.emitOutbox(
      {
        eventType: 'task.assigned',
        taskId,
        payload: {
          actorStaffId: actor.staffId,
          recipientStaffIds: [dto.memberId],
          title: existing.title,
        },
      },
      tx,
    );
  });

  const assigneesMap = await platformTasksRepo.findAssigneesMap([taskId]);
  return { taskId, assignees: assigneesMap.get(taskId) ?? [] };
}

export async function unassignPlatformTask(
  taskId: string,
  staffId: string,
  actor: PlatformTaskActor,
) {
  const existing = await platformTasksRepo.findVisibleById(
    taskId,
    actor.staffId,
    actor.permissions,
  );
  if (!existing) throw AppError.notFound('Task not found');

  const isAssignee = await platformTasksRepo.isStaffAssigned(taskId, actor.staffId);
  if (
    !canActOnPlatformTask({
      visibility: existing.visibility as PlatformTaskVisibility,
      createdByStaffId: existing.createdByStaffId,
      actorStaffId: actor.staffId,
      permissions: actor.permissions,
      isAssignee,
      action: 'assign',
    })
  ) {
    throw AppError.forbidden('You do not have permission to unassign this task');
  }

  await withPlatformTransaction(async (tx) => {
    const removed = await platformTasksRepo.removeAssignee(taskId, staffId, tx);
    if (removed) {
      await platformTasksRepo.recordActivity(
        {
          taskId,
          actorStaffId: actor.staffId,
          eventType: 'TASK_UNASSIGNED',
          oldValue: { staffId },
          requestId: actor.requestId,
        },
        tx,
      );
    }
  });

  const assigneesMap = await platformTasksRepo.findAssigneesMap([taskId]);
  return { taskId, assignees: assigneesMap.get(taskId) ?? [] };
}

export async function bulkUpdatePlatformTaskStatus(
  dto: BulkTaskStatusDto,
  actor: PlatformTaskActor,
) {
  const results: Array<{ taskId: string; success: boolean; error?: string }> = [];
  for (const item of dto.items) {
    try {
      await updatePlatformTask(item.taskId, { status: dto.status, version: item.version }, actor);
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

export async function bulkAssignPlatformTasks(dto: BulkTaskAssignDto, actor: PlatformTaskActor) {
  await validatePlatformStaffAssignees([dto.memberId]);
  const results: Array<{ taskId: string; success: boolean; error?: string }> = [];
  for (const taskId of dto.taskIds) {
    try {
      await assignPlatformTask(taskId, { memberId: dto.memberId, role: dto.role }, actor);
      results.push({ taskId, success: true });
    } catch (err: unknown) {
      results.push({
        taskId: taskId,
        success: false,
        error: err instanceof Error ? err.message : 'Failed to assign task',
      });
    }
  }
  return { results };
}

export async function bulkDeletePlatformTasks(dto: BulkTaskDeleteDto, actor: PlatformTaskActor) {
  const results: Array<{ taskId: string; success: boolean; error?: string }> = [];
  for (const taskId of Array.from(new Set(dto.taskIds))) {
    try {
      await deletePlatformTask(taskId, actor);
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

export async function getPlatformTaskCalendar(
  query: CalendarTasksQueryDto,
  actor: PlatformTaskActor,
) {
  const tasks = await platformTasksRepo.listForCalendar(query, actor.staffId, actor.permissions);
  const assigneesMap = await platformTasksRepo.findAssigneesMap(
    tasks.slice(0, 500).map((t) => t.id),
  );
  return buildTaskCalendarEvents(tasks, assigneesMap);
}

export async function getPlatformTaskSummary(actor: PlatformTaskActor) {
  return platformTasksRepo.getSummary(actor.staffId, actor.permissions);
}

export async function listPlatformTaskActivity(taskId: string, actor: PlatformTaskActor) {
  await getPlatformTaskById(taskId, actor);
  return platformTasksRepo.listActivity(taskId);
}

export async function listPlatformTaskComments(taskId: string, actor: PlatformTaskActor) {
  await getPlatformTaskById(taskId, actor);
  return platformTasksRepo.listComments(taskId);
}

export async function addPlatformTaskComment(
  taskId: string,
  dto: CreateTaskCommentDto,
  actor: PlatformTaskActor,
) {
  const task = await platformTasksRepo.findVisibleById(taskId, actor.staffId, actor.permissions);
  if (!task) throw AppError.notFound('Task not found');

  const isAssignee = await platformTasksRepo.isStaffAssigned(taskId, actor.staffId);
  if (
    !canActOnPlatformTask({
      visibility: task.visibility as PlatformTaskVisibility,
      createdByStaffId: task.createdByStaffId,
      actorStaffId: actor.staffId,
      permissions: actor.permissions,
      isAssignee,
      action: 'comment',
    })
  ) {
    throw AppError.forbidden('You do not have permission to comment on this task');
  }

  return withPlatformTransaction(async (tx) => {
    const comment = await platformTasksRepo.createComment(
      { taskId, authorStaffId: actor.staffId, body: dto.body },
      tx,
    );
    await platformTasksRepo.recordActivity(
      {
        taskId,
        actorStaffId: actor.staffId,
        eventType: 'TASK_COMMENT_ADDED',
        newValue: { commentId: comment.id },
        requestId: actor.requestId,
      },
      tx,
    );
    await platformTasksRepo.emitOutbox(
      {
        eventType: 'task.commented',
        taskId,
        payload: { actorStaffId: actor.staffId, commentId: comment.id, title: task.title },
      },
      tx,
    );
    return comment;
  });
}

export async function updatePlatformTaskComment(
  taskId: string,
  commentId: string,
  dto: UpdateTaskCommentDto,
  actor: PlatformTaskActor,
) {
  await getPlatformTaskById(taskId, actor);
  const existing = await platformTasksRepo.findCommentById(taskId, commentId);
  if (!existing) throw AppError.notFound('Comment not found');

  const canManage =
    actor.permissions.includes('*') || actor.permissions.includes(TASK_PERMISSION_KEYS.MANAGE);
  if (existing.authorStaffId !== actor.staffId && !canManage) {
    throw AppError.forbidden('Only the comment author can edit this comment');
  }

  return withPlatformTransaction(async (tx) => {
    const updated = await platformTasksRepo.updateComment(taskId, commentId, dto.body, tx);
    if (!updated) throw AppError.notFound('Comment not found');
    return updated;
  });
}

export async function deletePlatformTaskComment(
  taskId: string,
  commentId: string,
  actor: PlatformTaskActor,
) {
  await getPlatformTaskById(taskId, actor);
  const existing = await platformTasksRepo.findCommentById(taskId, commentId);
  if (!existing) throw AppError.notFound('Comment not found');

  const canManage =
    actor.permissions.includes('*') || actor.permissions.includes(TASK_PERMISSION_KEYS.MANAGE);
  if (existing.authorStaffId !== actor.staffId && !canManage) {
    throw AppError.forbidden('Only the comment author can delete this comment');
  }

  await withPlatformTransaction((tx) => platformTasksRepo.softDeleteComment(taskId, commentId, tx));
  return { deleted: true, id: commentId };
}
