import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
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
  tenantMembers,
  tenantTaskActivities,
  tenantTaskAssignees,
  tenantTaskComments,
  tenantTasks,
  users,
  type NewTenantTask,
  type TenantTask,
  type TenantTaskAssignee,
} from '@/db/schema';
import { primaryDbHandle, tenantDb } from '@/db/tenancy/context';
import {
  enforceProposedResource,
  resourcePolicyWhere,
} from '@/modules/access/pbac/context/pbac.resource-scope';
import { insertOutboxEvent } from '@/modules/audit/outbox.repository';

import type { TaskActivityActorType, TaskAssignmentRole } from './task.constants';
import type { TaskAssigneeSummary } from './tasks.domain';
import type { CalendarTasksQueryDto, ListTasksQueryDto } from './tasks.dto';
import { visibleTasksCondition, type TenantVisibilityActor } from './tasks.policy';

function parseCsv(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export const tenantTasksRepo = {
  async findById(
    tenantId: string,
    taskId: string,
    includeDeleted = false,
    executor: DbExecutor = tenantDb(),
  ): Promise<TenantTask | null> {
    const conditions = [eq(tenantTasks.tenantId, tenantId), eq(tenantTasks.id, taskId)];
    const scope = await resourcePolicyWhere(tenantId, 'tasks', getTableColumns(tenantTasks));
    if (scope) conditions.push(scope);
    if (!includeDeleted) conditions.push(isNull(tenantTasks.deletedAt));

    const [row] = await executor
      .select()
      .from(tenantTasks)
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  },

  async findVisibleById(
    actor: TenantVisibilityActor,
    taskId: string,
    includeDeleted = false,
    executor: DbExecutor = tenantDb(),
    policyAction?: 'read',
  ): Promise<TenantTask | null> {
    const conditions: SQL[] = [
      eq(tenantTasks.tenantId, actor.tenantId),
      eq(tenantTasks.id, taskId),
      visibleTasksCondition(actor),
    ];
    const scope = await resourcePolicyWhere(
      actor.tenantId,
      'tasks',
      getTableColumns(tenantTasks),
      policyAction,
    );
    if (scope) conditions.push(scope);
    if (!includeDeleted) conditions.push(isNull(tenantTasks.deletedAt));

    const [row] = await executor
      .select()
      .from(tenantTasks)
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  },

  async findAssigneesMap(
    tenantId: string,
    taskIds: string[],
    executor: DbExecutor = tenantDb(),
  ): Promise<Map<string, TaskAssigneeSummary[]>> {
    const map = new Map<string, TaskAssigneeSummary[]>();
    if (taskIds.length === 0) return map;

    const rows = await executor
      .select({
        taskId: tenantTaskAssignees.taskId,
        memberId: tenantTaskAssignees.memberId,
        userId: tenantMembers.userId,
        role: tenantTaskAssignees.role,
      })
      .from(tenantTaskAssignees)
      .innerJoin(tenantMembers, eq(tenantTaskAssignees.memberId, tenantMembers.id))
      .where(
        and(
          eq(tenantTaskAssignees.tenantId, tenantId),
          inArray(tenantTaskAssignees.taskId, taskIds),
          isNull(tenantTaskAssignees.removedAt),
        ),
      );

    if (rows.length === 0) return map;

    const userIds = Array.from(new Set(rows.map((r) => r.userId)));
    const userRows = await primaryDbHandle()
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, userIds));
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    for (const r of rows) {
      const u = userMap.get(r.userId);
      const list = map.get(r.taskId) ?? [];
      list.push({
        memberId: r.memberId,
        role: r.role,
        name: u ? `${u.firstName} ${u.lastName}`.trim() : undefined,
        email: u?.email,
      });
      map.set(r.taskId, list);
    }
    return map;
  },

  async isMemberAssigned(
    tenantId: string,
    taskId: string,
    memberId: string,
    executor: DbExecutor = tenantDb(),
  ): Promise<boolean> {
    const [row] = await executor
      .select({ id: tenantTaskAssignees.id })
      .from(tenantTaskAssignees)
      .where(
        and(
          eq(tenantTaskAssignees.tenantId, tenantId),
          eq(tenantTaskAssignees.taskId, taskId),
          eq(tenantTaskAssignees.memberId, memberId),
          isNull(tenantTaskAssignees.removedAt),
        ),
      )
      .limit(1);
    return Boolean(row);
  },

  async list(
    actor: TenantVisibilityActor,
    query: ListTasksQueryDto,
    executor: DbExecutor = tenantDb(),
  ): Promise<{ items: TenantTask[]; total: number }> {
    const conditions: SQL[] = [
      eq(tenantTasks.tenantId, actor.tenantId),
      isNull(tenantTasks.deletedAt),
      visibleTasksCondition(actor),
    ];

    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(ilike(tenantTasks.title, pattern), ilike(tenantTasks.description, pattern))!,
      );
    }

    const statuses = parseCsv(query.status);
    if (statuses.length > 0) conditions.push(inArray(tenantTasks.status, statuses));

    const priorities = parseCsv(query.priority);
    if (priorities.length > 0) conditions.push(inArray(tenantTasks.priority, priorities));

    if (query.visibility) conditions.push(eq(tenantTasks.visibility, query.visibility));
    if (query.departmentId) conditions.push(eq(tenantTasks.departmentId, query.departmentId));
    if (query.createdBy) conditions.push(eq(tenantTasks.createdByMemberId, query.createdBy));
    if (query.dueFrom) conditions.push(gte(tenantTasks.dueDate, query.dueFrom));
    if (query.dueTo) conditions.push(lte(tenantTasks.dueDate, query.dueTo));

    if (query.assigneeId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM "TaskAssignee" a WHERE a."tenantId" = ${actor.tenantId} AND a."taskId" = ${tenantTasks.id} AND a."memberId" = ${query.assigneeId} AND a."removedAt" IS NULL)`,
      );
    }

    if (query.overdue) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const now = new Date();
      conditions.push(
        and(
          sql`${tenantTasks.status} NOT IN ('COMPLETED', 'CANCELLED')`,
          or(
            and(eq(tenantTasks.isAllDay, true), lte(tenantTasks.dueDate, todayStr)),
            and(
              eq(tenantTasks.isAllDay, false),
              sql`COALESCE(${tenantTasks.endsAt}, ${tenantTasks.startsAt}) < ${now}`,
            ),
          ),
        )!,
      );
    }

    const scope = await resourcePolicyWhere(actor.tenantId, 'tasks', getTableColumns(tenantTasks));
    if (scope) conditions.push(scope);
    const whereClause = and(...conditions);
    const sortCol = {
      createdAt: tenantTasks.createdAt,
      updatedAt: tenantTasks.updatedAt,
      dueDate: tenantTasks.dueDate,
      priority: tenantTasks.priority,
      status: tenantTasks.status,
      title: tenantTasks.title,
    }[query.sortBy];
    const orderFn = query.sortOrder === 'asc' ? asc : desc;

    const [countRow] = await executor
      .select({ count: sql<number>`count(*)::int` })
      .from(tenantTasks)
      .where(whereClause);

    const items = await executor
      .select()
      .from(tenantTasks)
      .where(whereClause)
      .orderBy(orderFn(sortCol))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    return { items, total: Number(countRow?.count ?? 0) };
  },

  async listForCalendar(
    actor: TenantVisibilityActor,
    query: CalendarTasksQueryDto,
    executor: DbExecutor = tenantDb(),
  ): Promise<TenantTask[]> {
    const startDateStr = query.start.toISOString().slice(0, 10);
    const endDateStr = query.end.toISOString().slice(0, 10);
    const scope = await resourcePolicyWhere(actor.tenantId, 'tasks', getTableColumns(tenantTasks));

    const conditions: SQL[] = [
      eq(tenantTasks.tenantId, actor.tenantId),
      isNull(tenantTasks.deletedAt),
      visibleTasksCondition(actor),
      or(
        and(gte(tenantTasks.dueDate, startDateStr), lte(tenantTasks.dueDate, endDateStr)),
        and(gte(tenantTasks.startDate, startDateStr), lte(tenantTasks.startDate, endDateStr)),
        and(lte(tenantTasks.startDate, endDateStr), gte(tenantTasks.dueDate, startDateStr)),
        and(gte(tenantTasks.startsAt, query.start), lte(tenantTasks.startsAt, query.end)),
        and(gte(tenantTasks.endsAt, query.start), lte(tenantTasks.endsAt, query.end)),
        and(lte(tenantTasks.startsAt, query.end), gte(tenantTasks.endsAt, query.start)),
      )!,
    ];

    const statuses = parseCsv(query.status);
    if (statuses.length > 0) conditions.push(inArray(tenantTasks.status, statuses));

    const priorities = parseCsv(query.priority);
    if (priorities.length > 0) conditions.push(inArray(tenantTasks.priority, priorities));

    if (query.departmentId) conditions.push(eq(tenantTasks.departmentId, query.departmentId));

    if (query.assigneeId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM "TaskAssignee" a WHERE a."tenantId" = ${actor.tenantId} AND a."taskId" = ${tenantTasks.id} AND a."memberId" = ${query.assigneeId} AND a."removedAt" IS NULL)`,
      );
    }

    if (scope) conditions.push(scope);
    return executor
      .select()
      .from(tenantTasks)
      .where(and(...conditions))
      .orderBy(asc(tenantTasks.dueDate), asc(tenantTasks.startsAt))
      .limit(501); // 501 lets service detect `truncated` cleanly
  },

  async create(values: NewTenantTask, executor: DbExecutor): Promise<TenantTask> {
    await resourcePolicyWhere(values.tenantId, 'tasks', getTableColumns(tenantTasks));
    await enforceProposedResource('tasks', values);
    const [row] = await executor.insert(tenantTasks).values(values).returning();
    return row!;
  },

  async updateWithVersion(
    tenantId: string,
    taskId: string,
    expectedVersion: number,
    patch: Partial<NewTenantTask>,
    requireDeleted = false,
    executor: DbExecutor = tenantDb(),
  ): Promise<TenantTask | null> {
    const conditions = [
      eq(tenantTasks.tenantId, tenantId),
      eq(tenantTasks.id, taskId),
      eq(tenantTasks.version, expectedVersion),
      requireDeleted ? isNotNull(tenantTasks.deletedAt) : isNull(tenantTasks.deletedAt),
    ];

    const [row] = await executor
      .update(tenantTasks)
      .set({
        ...patch,
        version: sql`${tenantTasks.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(...conditions))
      .returning();

    return row ?? null;
  },

  async softDelete(
    tenantId: string,
    taskId: string,
    updatedByMemberId: string,
    executor: DbExecutor,
  ): Promise<TenantTask | null> {
    const [row] = await executor
      .update(tenantTasks)
      .set({
        deletedAt: new Date(),
        updatedByMemberId,
        version: sql`${tenantTasks.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(tenantTasks.tenantId, tenantId),
          eq(tenantTasks.id, taskId),
          isNull(tenantTasks.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  async upsertAssignee(
    params: {
      tenantId: string;
      taskId: string;
      memberId: string;
      role: TaskAssignmentRole;
      assignedByMemberId: string;
    },
    executor: DbExecutor,
  ): Promise<TenantTaskAssignee> {
    if (params.role === 'PRIMARY') {
      await executor
        .update(tenantTaskAssignees)
        .set({ removedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(tenantTaskAssignees.tenantId, params.tenantId),
            eq(tenantTaskAssignees.taskId, params.taskId),
            eq(tenantTaskAssignees.role, 'PRIMARY'),
            isNull(tenantTaskAssignees.removedAt),
          ),
        );
    }

    const [existing] = await executor
      .select()
      .from(tenantTaskAssignees)
      .where(
        and(
          eq(tenantTaskAssignees.tenantId, params.tenantId),
          eq(tenantTaskAssignees.taskId, params.taskId),
          eq(tenantTaskAssignees.memberId, params.memberId),
          isNull(tenantTaskAssignees.removedAt),
        ),
      )
      .limit(1);

    if (existing) {
      const [updated] = await executor
        .update(tenantTaskAssignees)
        .set({ role: params.role, updatedAt: new Date() })
        .where(eq(tenantTaskAssignees.id, existing.id))
        .returning();
      return updated!;
    }

    const [created] = await executor
      .insert(tenantTaskAssignees)
      .values({
        tenantId: params.tenantId,
        taskId: params.taskId,
        memberId: params.memberId,
        role: params.role,
        assignedByMemberId: params.assignedByMemberId,
      })
      .returning();
    return created!;
  },

  async removeAssignee(
    tenantId: string,
    taskId: string,
    memberId: string,
    executor: DbExecutor,
  ): Promise<boolean> {
    const rows = await executor
      .update(tenantTaskAssignees)
      .set({ removedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(tenantTaskAssignees.tenantId, tenantId),
          eq(tenantTaskAssignees.taskId, taskId),
          eq(tenantTaskAssignees.memberId, memberId),
          isNull(tenantTaskAssignees.removedAt),
        ),
      )
      .returning({ id: tenantTaskAssignees.id });
    return rows.length > 0;
  },

  async recordActivity(
    params: {
      tenantId: string;
      taskId: string;
      actorType?: TaskActivityActorType;
      actorMemberId: string | null;
      impersonatorUserId?: string | null;
      eventType: string;
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      requestId?: string | null;
    },
    executor: DbExecutor,
  ): Promise<void> {
    await executor.insert(tenantTaskActivities).values({
      tenantId: params.tenantId,
      taskId: params.taskId,
      actorType: params.actorType ?? 'USER',
      actorMemberId: params.actorMemberId,
      impersonatorUserId: params.impersonatorUserId ?? null,
      eventType: params.eventType,
      oldValue: params.oldValue ?? null,
      newValue: params.newValue ?? null,
      requestId: params.requestId ?? null,
    });
  },

  async emitOutbox(
    params: {
      tenantId: string;
      eventType: string;
      taskId: string;
      payload: Record<string, unknown>;
    },
    executor: DbExecutor,
  ): Promise<void> {
    await insertOutboxEvent(
      {
        eventType: params.eventType,
        tenantId: params.tenantId,
        payload: {
          ...params.payload,
          tenantId: params.tenantId,
          taskId: params.taskId,
          scope: 'TENANT',
        },
      },
      executor,
    );
  },

  async getSummary(
    actor: TenantVisibilityActor,
    executor: DbExecutor = tenantDb(),
  ): Promise<{
    totalActive: number;
    dueToday: number;
    overdue: number;
    inProgress: number;
    completedThisWeek: number;
  }> {
    const todayStr = new Date().toISOString().slice(0, 10);
    const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const scope = await resourcePolicyWhere(actor.tenantId, 'tasks', getTableColumns(tenantTasks));

    const [row] = await executor
      .select({
        totalActive: sql<number>`count(*) FILTER (WHERE ${tenantTasks.status} NOT IN ('COMPLETED', 'CANCELLED'))::int`,
        dueToday: sql<number>`count(*) FILTER (WHERE ${tenantTasks.status} NOT IN ('COMPLETED', 'CANCELLED') AND ${tenantTasks.dueDate} = ${todayStr})::int`,
        overdue: sql<number>`count(*) FILTER (WHERE ${tenantTasks.status} NOT IN ('COMPLETED', 'CANCELLED') AND ${tenantTasks.dueDate} < ${todayStr})::int`,
        inProgress: sql<number>`count(*) FILTER (WHERE ${tenantTasks.status} = 'IN_PROGRESS')::int`,
        completedThisWeek: sql<number>`count(*) FILTER (WHERE ${tenantTasks.status} = 'COMPLETED' AND ${tenantTasks.completedAt} >= ${weekAgoIso}::timestamptz)::int`,
      })
      .from(tenantTasks)
      .where(
        and(
          eq(tenantTasks.tenantId, actor.tenantId),
          isNull(tenantTasks.deletedAt),
          visibleTasksCondition(actor),
          scope,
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

  async listActivity(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    const rows = await executor
      .select({
        id: tenantTaskActivities.id,
        taskId: tenantTaskActivities.taskId,
        actorType: tenantTaskActivities.actorType,
        actorMemberId: tenantTaskActivities.actorMemberId,
        impersonatorUserId: tenantTaskActivities.impersonatorUserId,
        eventType: tenantTaskActivities.eventType,
        oldValue: tenantTaskActivities.oldValue,
        newValue: tenantTaskActivities.newValue,
        requestId: tenantTaskActivities.requestId,
        createdAt: tenantTaskActivities.createdAt,
        userId: tenantMembers.userId,
      })
      .from(tenantTaskActivities)
      .leftJoin(tenantMembers, eq(tenantTaskActivities.actorMemberId, tenantMembers.id))
      .where(
        and(eq(tenantTaskActivities.tenantId, tenantId), eq(tenantTaskActivities.taskId, taskId)),
      )
      .orderBy(desc(tenantTaskActivities.createdAt))
      .limit(100);

    if (rows.length === 0) return [];
    const userIds = Array.from(
      new Set(rows.map((r) => r.userId).filter((id): id is string => Boolean(id))),
    );
    const userRows =
      userIds.length > 0
        ? await primaryDbHandle()
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
              email: users.email,
            })
            .from(users)
            .where(inArray(users.id, userIds))
        : [];
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    return rows.map((r) => {
      const u = r.userId ? userMap.get(r.userId) : undefined;
      return {
        ...r,
        actorName: u ? `${u.firstName} ${u.lastName}`.trim() : undefined,
        actorEmail: u?.email,
      };
    });
  },

  async listComments(tenantId: string, taskId: string, executor: DbExecutor = tenantDb()) {
    const rows = await executor
      .select({
        id: tenantTaskComments.id,
        taskId: tenantTaskComments.taskId,
        authorMemberId: tenantTaskComments.authorMemberId,
        body: tenantTaskComments.body,
        editedAt: tenantTaskComments.editedAt,
        createdAt: tenantTaskComments.createdAt,
        updatedAt: tenantTaskComments.updatedAt,
        userId: tenantMembers.userId,
      })
      .from(tenantTaskComments)
      .innerJoin(tenantMembers, eq(tenantTaskComments.authorMemberId, tenantMembers.id))
      .where(
        and(
          eq(tenantTaskComments.tenantId, tenantId),
          eq(tenantTaskComments.taskId, taskId),
          isNull(tenantTaskComments.deletedAt),
        ),
      )
      .orderBy(asc(tenantTaskComments.createdAt))
      .limit(200);

    if (rows.length === 0) return [];
    const userIds = Array.from(new Set(rows.map((r) => r.userId)));
    const userRows = await primaryDbHandle()
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, userIds));
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    return rows.map((r) => {
      const u = userMap.get(r.userId);
      return {
        ...r,
        authorName: u ? `${u.firstName} ${u.lastName}`.trim() : undefined,
        authorEmail: u?.email,
      };
    });
  },

  async findCommentById(
    tenantId: string,
    taskId: string,
    commentId: string,
    executor: DbExecutor = tenantDb(),
  ) {
    const [row] = await executor
      .select()
      .from(tenantTaskComments)
      .where(
        and(
          eq(tenantTaskComments.tenantId, tenantId),
          eq(tenantTaskComments.taskId, taskId),
          eq(tenantTaskComments.id, commentId),
          isNull(tenantTaskComments.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async createComment(
    params: { tenantId: string; taskId: string; authorMemberId: string; body: string },
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .insert(tenantTaskComments)
      .values({
        tenantId: params.tenantId,
        taskId: params.taskId,
        authorMemberId: params.authorMemberId,
        body: params.body,
      })
      .returning();
    return row!;
  },

  async updateComment(
    tenantId: string,
    taskId: string,
    commentId: string,
    body: string,
    executor: DbExecutor,
  ) {
    const [row] = await executor
      .update(tenantTaskComments)
      .set({ body, editedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(tenantTaskComments.tenantId, tenantId),
          eq(tenantTaskComments.taskId, taskId),
          eq(tenantTaskComments.id, commentId),
          isNull(tenantTaskComments.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  async softDeleteComment(
    tenantId: string,
    taskId: string,
    commentId: string,
    executor: DbExecutor,
  ): Promise<boolean> {
    const rows = await executor
      .update(tenantTaskComments)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(tenantTaskComments.tenantId, tenantId),
          eq(tenantTaskComments.taskId, taskId),
          eq(tenantTaskComments.id, commentId),
          isNull(tenantTaskComments.deletedAt),
        ),
      )
      .returning({ id: tenantTaskComments.id });
    return rows.length > 0;
  },
};
