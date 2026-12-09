import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  platformStaff,
  platformTaskActivities,
  platformTaskAssignees,
  platformTaskComments,
  platformTasks,
  type NewPlatformTask,
  type PlatformTask,
  type PlatformTaskAssignee,
} from '@/db/schema';
import { primaryDbHandle } from '@/db/tenancy/context';
import { insertOutboxEvent } from '@/modules/audit/outbox.repository';
import {
  TASK_PERMISSION_KEYS,
  type TaskActivityActorType,
  type TaskAssignmentRole,
} from '@/modules/tasks/task.constants';
import type { TaskAssigneeSummary } from '@/modules/tasks/tasks.domain';
import type { CalendarTasksQueryDto, ListTasksQueryDto } from '@/modules/tasks/tasks.dto';

function parseCsv(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export function visiblePlatformTasksCondition(
  actorStaffId: string,
  permissions: readonly string[],
): SQL {
  const canManage = permissions.includes('*') || permissions.includes(TASK_PERMISSION_KEYS.MANAGE);
  const canRead = canManage || permissions.includes(TASK_PERMISSION_KEYS.READ);
  if (!canRead) return sql`FALSE`;
  if (canManage) return sql`TRUE`;

  return or(
    eq(platformTasks.visibility, 'PLATFORM'),
    eq(platformTasks.createdByStaffId, actorStaffId),
    sql`EXISTS (SELECT 1 FROM "PlatformTaskAssignee" a WHERE a."taskId" = ${platformTasks.id} AND a."staffId" = ${actorStaffId} AND a."removedAt" IS NULL)`,
  )!;
}

export const platformTasksRepo = {
  async findById(
    taskId: string,
    includeDeleted = false,
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<PlatformTask | null> {
    const conditions = [eq(platformTasks.id, taskId)];
    if (!includeDeleted) conditions.push(isNull(platformTasks.deletedAt));
    const [row] = await executor
      .select()
      .from(platformTasks)
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  },

  async findVisibleById(
    taskId: string,
    actorStaffId: string,
    permissions: readonly string[],
    includeDeleted = false,
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<PlatformTask | null> {
    const conditions: SQL[] = [
      eq(platformTasks.id, taskId),
      visiblePlatformTasksCondition(actorStaffId, permissions),
    ];
    if (!includeDeleted) conditions.push(isNull(platformTasks.deletedAt));
    const [row] = await executor
      .select()
      .from(platformTasks)
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  },

  async findAssigneesMap(
    taskIds: string[],
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<Map<string, TaskAssigneeSummary[]>> {
    const map = new Map<string, TaskAssigneeSummary[]>();
    if (taskIds.length === 0) return map;

    const rows = await executor
      .select({
        taskId: platformTaskAssignees.taskId,
        memberId: platformTaskAssignees.staffId,
        role: platformTaskAssignees.role,
        name: platformStaff.displayName,
        email: platformStaff.email,
      })
      .from(platformTaskAssignees)
      .innerJoin(platformStaff, eq(platformTaskAssignees.staffId, platformStaff.id))
      .where(
        and(
          inArray(platformTaskAssignees.taskId, taskIds),
          isNull(platformTaskAssignees.removedAt),
        ),
      );

    for (const r of rows) {
      const list = map.get(r.taskId) ?? [];
      list.push({
        memberId: r.memberId,
        role: r.role,
        name: r.name ?? undefined,
        email: r.email,
      });
      map.set(r.taskId, list);
    }
    return map;
  },

  async isStaffAssigned(
    taskId: string,
    staffId: string,
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<boolean> {
    const [row] = await executor
      .select({ id: platformTaskAssignees.id })
      .from(platformTaskAssignees)
      .where(
        and(
          eq(platformTaskAssignees.taskId, taskId),
          eq(platformTaskAssignees.staffId, staffId),
          isNull(platformTaskAssignees.removedAt),
        ),
      )
      .limit(1);
    return Boolean(row);
  },

  async list(
    query: ListTasksQueryDto,
    actorStaffId: string,
    permissions: readonly string[],
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<{ items: PlatformTask[]; total: number }> {
    const conditions: SQL[] = [
      isNull(platformTasks.deletedAt),
      visiblePlatformTasksCondition(actorStaffId, permissions),
    ];

    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(ilike(platformTasks.title, pattern), ilike(platformTasks.description, pattern))!,
      );
    }

    const statuses = parseCsv(query.status);
    if (statuses.length > 0) conditions.push(inArray(platformTasks.status, statuses));

    const priorities = parseCsv(query.priority);
    if (priorities.length > 0) conditions.push(inArray(platformTasks.priority, priorities));

    if (query.createdBy) conditions.push(eq(platformTasks.createdByStaffId, query.createdBy));
    if (query.dueFrom) conditions.push(gte(platformTasks.dueDate, query.dueFrom));
    if (query.dueTo) conditions.push(lte(platformTasks.dueDate, query.dueTo));

    if (query.assigneeId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM "PlatformTaskAssignee" a WHERE a."taskId" = ${platformTasks.id} AND a."staffId" = ${query.assigneeId} AND a."removedAt" IS NULL)`,
      );
    }

    if (query.overdue) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const now = new Date();
      conditions.push(
        and(
          sql`${platformTasks.status} NOT IN ('COMPLETED', 'CANCELLED')`,
          or(
            and(eq(platformTasks.isAllDay, true), lte(platformTasks.dueDate, todayStr)),
            and(
              eq(platformTasks.isAllDay, false),
              sql`COALESCE(${platformTasks.endsAt}, ${platformTasks.startsAt}) < ${now}`,
            ),
          ),
        )!,
      );
    }

    const whereClause = and(...conditions);
    const sortCol = {
      createdAt: platformTasks.createdAt,
      updatedAt: platformTasks.updatedAt,
      dueDate: platformTasks.dueDate,
      priority: platformTasks.priority,
      status: platformTasks.status,
      title: platformTasks.title,
    }[query.sortBy];
    const orderFn = query.sortOrder === 'asc' ? asc : desc;

    const [countRow] = await executor
      .select({ count: sql<number>`count(*)::int` })
      .from(platformTasks)
      .where(whereClause);

    const items = await executor
      .select()
      .from(platformTasks)
      .where(whereClause)
      .orderBy(orderFn(sortCol))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    return { items, total: Number(countRow?.count ?? 0) };
  },

  async listForCalendar(
    query: CalendarTasksQueryDto,
    actorStaffId: string,
    permissions: readonly string[],
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<PlatformTask[]> {
    const startDateStr = query.start.toISOString().slice(0, 10);
    const endDateStr = query.end.toISOString().slice(0, 10);
    const conditions: SQL[] = [
      isNull(platformTasks.deletedAt),
      visiblePlatformTasksCondition(actorStaffId, permissions),
      or(
        and(gte(platformTasks.dueDate, startDateStr), lte(platformTasks.dueDate, endDateStr)),
        and(gte(platformTasks.startDate, startDateStr), lte(platformTasks.startDate, endDateStr)),
        and(gte(platformTasks.startsAt, query.start), lte(platformTasks.startsAt, query.end)),
        and(gte(platformTasks.endsAt, query.start), lte(platformTasks.endsAt, query.end)),
      )!,
    ];

    const statuses = parseCsv(query.status);
    if (statuses.length > 0) conditions.push(inArray(platformTasks.status, statuses));

    const priorities = parseCsv(query.priority);
    if (priorities.length > 0) conditions.push(inArray(platformTasks.priority, priorities));

    if (query.assigneeId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM "PlatformTaskAssignee" a WHERE a."taskId" = ${platformTasks.id} AND a."staffId" = ${query.assigneeId} AND a."removedAt" IS NULL)`,
      );
    }

    return executor
      .select()
      .from(platformTasks)
      .where(and(...conditions))
      .orderBy(asc(platformTasks.dueDate), asc(platformTasks.startsAt))
      .limit(501);
  },

  async create(values: NewPlatformTask, executor: DbExecutor): Promise<PlatformTask> {
    const [row] = await executor.insert(platformTasks).values(values).returning();
    return row!;
  },

  async updateWithVersion(
    taskId: string,
    expectedVersion: number,
    patch: Partial<NewPlatformTask>,
    requireDeleted = false,
    executor: DbExecutor = primaryDbHandle(),
  ): Promise<PlatformTask | null> {
    const [row] = await executor
      .update(platformTasks)
      .set({
        ...patch,
        version: sql`${platformTasks.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(platformTasks.id, taskId),
          eq(platformTasks.version, expectedVersion),
          requireDeleted ? isNotNull(platformTasks.deletedAt) : isNull(platformTasks.deletedAt),
        ),
      )
      .returning();

    return row ?? null;
  },

  async softDelete(
    taskId: string,
    updatedByStaffId: string,
    executor: DbExecutor,
  ): Promise<PlatformTask | null> {
    const [row] = await executor
      .update(platformTasks)
      .set({
        deletedAt: new Date(),
        updatedByStaffId,
        version: sql`${platformTasks.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(platformTasks.id, taskId), isNull(platformTasks.deletedAt)))
      .returning();
    return row ?? null;
  },

  async upsertAssignee(
    params: {
      taskId: string;
      staffId: string;
      role: TaskAssignmentRole;
      assignedByStaffId: string;
    },
    executor: DbExecutor,
  ): Promise<PlatformTaskAssignee> {
    if (params.role === 'PRIMARY') {
      await executor
        .update(platformTaskAssignees)
        .set({ removedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(platformTaskAssignees.taskId, params.taskId),
            eq(platformTaskAssignees.role, 'PRIMARY'),
            isNull(platformTaskAssignees.removedAt),
          ),
        );
    }

    const [existing] = await executor
      .select()
      .from(platformTaskAssignees)
      .where(
        and(
          eq(platformTaskAssignees.taskId, params.taskId),
          eq(platformTaskAssignees.staffId, params.staffId),
          isNull(platformTaskAssignees.removedAt),
        ),
      )
      .limit(1);

    if (existing) {
      const [updated] = await executor
        .update(platformTaskAssignees)
        .set({ role: params.role, updatedAt: new Date() })
        .where(eq(platformTaskAssignees.id, existing.id))
        .returning();
      return updated!;
    }

    const [created] = await executor
      .insert(platformTaskAssignees)
      .values({
        taskId: params.taskId,
        staffId: params.staffId,
        role: params.role,
        assignedByStaffId: params.assignedByStaffId,
      })
      .returning();
    return created!;
  },

  async removeAssignee(taskId: string, staffId: string, executor: DbExecutor): Promise<boolean> {
    const rows = await executor
      .update(platformTaskAssignees)
      .set({ removedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(platformTaskAssignees.taskId, taskId),
          eq(platformTaskAssignees.staffId, staffId),
          isNull(platformTaskAssignees.removedAt),
        ),
      )
      .returning({ id: platformTaskAssignees.id });
    return rows.length > 0;
  },

  async recordActivity(
    params: {
      taskId: string;
      actorType?: TaskActivityActorType;
      actorStaffId: string | null;
      eventType: string;
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      requestId?: string | null;
    },
    executor: DbExecutor,
  ): Promise<void> {
    await executor.insert(platformTaskActivities).values({
      taskId: params.taskId,
      actorType: params.actorType ?? 'STAFF',
      actorStaffId: params.actorStaffId,
      eventType: params.eventType,
      oldValue: params.oldValue ?? null,
      newValue: params.newValue ?? null,
      requestId: params.requestId ?? null,
    });
  },

  async emitOutbox(
    params: { eventType: string; taskId: string; payload: Record<string, unknown> },
    executor: DbExecutor,
  ): Promise<void> {
    await insertOutboxEvent(
      {
        eventType: params.eventType,
        payload: {
          ...params.payload,
          tenantId: null,
          taskId: params.taskId,
          scope: 'PLATFORM',
        },
      },
      executor,
    );
  },

  async getSummary(
    actorStaffId: string,
    permissions: readonly string[],
    executor: DbExecutor = primaryDbHandle(),
  ) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [row] = await executor
      .select({
        totalActive: sql<number>`count(*) FILTER (WHERE ${platformTasks.status} NOT IN ('COMPLETED', 'CANCELLED'))::int`,
        dueToday: sql<number>`count(*) FILTER (WHERE ${platformTasks.status} NOT IN ('COMPLETED', 'CANCELLED') AND ${platformTasks.dueDate} = ${todayStr})::int`,
        overdue: sql<number>`count(*) FILTER (WHERE ${platformTasks.status} NOT IN ('COMPLETED', 'CANCELLED') AND ${platformTasks.dueDate} < ${todayStr})::int`,
        inProgress: sql<number>`count(*) FILTER (WHERE ${platformTasks.status} = 'IN_PROGRESS')::int`,
        completedThisWeek: sql<number>`count(*) FILTER (WHERE ${platformTasks.status} = 'COMPLETED' AND ${platformTasks.completedAt} >= ${weekAgoIso}::timestamptz)::int`,
      })
      .from(platformTasks)
      .where(
        and(
          isNull(platformTasks.deletedAt),
          visiblePlatformTasksCondition(actorStaffId, permissions),
        ),
      );

    return {
      totalActive: Number(row?.totalActive ?? 0),
      dueToday: Number(row?.dueToday ?? 0),
      overdue: Number(row?.overdue ?? 0),
      inProgress: Number(row?.inProgress ?? 0),
      completedThisWeek: Number(row?.completedThisWeek ?? 0),
    };
  },

  async listActivity(taskId: string, executor: DbExecutor = primaryDbHandle()) {
    return executor
      .select({
        id: platformTaskActivities.id,
        taskId: platformTaskActivities.taskId,
        actorType: platformTaskActivities.actorType,
        actorStaffId: platformTaskActivities.actorStaffId,
        actorName: platformStaff.displayName,
        actorEmail: platformStaff.email,
        eventType: platformTaskActivities.eventType,
        oldValue: platformTaskActivities.oldValue,
        newValue: platformTaskActivities.newValue,
        requestId: platformTaskActivities.requestId,
        createdAt: platformTaskActivities.createdAt,
      })
      .from(platformTaskActivities)
      .leftJoin(platformStaff, eq(platformTaskActivities.actorStaffId, platformStaff.id))
      .where(eq(platformTaskActivities.taskId, taskId))
      .orderBy(desc(platformTaskActivities.createdAt))
      .limit(100);
  },

  async listComments(taskId: string, executor: DbExecutor = primaryDbHandle()) {
    return executor
      .select({
        id: platformTaskComments.id,
        taskId: platformTaskComments.taskId,
        authorStaffId: platformTaskComments.authorStaffId,
        authorName: platformStaff.displayName,
        authorEmail: platformStaff.email,
        body: platformTaskComments.body,
        editedAt: platformTaskComments.editedAt,
        createdAt: platformTaskComments.createdAt,
        updatedAt: platformTaskComments.updatedAt,
      })
      .from(platformTaskComments)
      .leftJoin(platformStaff, eq(platformTaskComments.authorStaffId, platformStaff.id))
      .where(and(eq(platformTaskComments.taskId, taskId), isNull(platformTaskComments.deletedAt)))
      .orderBy(asc(platformTaskComments.createdAt))
      .limit(200);
  },

  async findCommentById(
    taskId: string,
    commentId: string,
    executor: DbExecutor = primaryDbHandle(),
  ) {
    const [row] = await executor
      .select()
      .from(platformTaskComments)
      .where(
        and(
          eq(platformTaskComments.taskId, taskId),
          eq(platformTaskComments.id, commentId),
          isNull(platformTaskComments.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async createComment(
    params: { taskId: string; authorStaffId: string; body: string },
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .insert(platformTaskComments)
      .values({
        taskId: params.taskId,
        authorStaffId: params.authorStaffId,
        body: params.body,
      })
      .returning();
    return row!;
  },

  async updateComment(taskId: string, commentId: string, body: string, executor: DbExecutor) {
    const [row] = await executor
      .update(platformTaskComments)
      .set({ body, editedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(platformTaskComments.taskId, taskId),
          eq(platformTaskComments.id, commentId),
          isNull(platformTaskComments.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  async softDeleteComment(
    taskId: string,
    commentId: string,
    executor: DbExecutor,
  ): Promise<boolean> {
    const rows = await executor
      .update(platformTaskComments)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(platformTaskComments.taskId, taskId),
          eq(platformTaskComments.id, commentId),
          isNull(platformTaskComments.deletedAt),
        ),
      )
      .returning({ id: platformTaskComments.id });
    return rows.length > 0;
  },
};
