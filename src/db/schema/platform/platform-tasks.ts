import { isNull, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  PLATFORM_TASK_VISIBILITIES,
  TASK_ACTIVITY_ACTOR_TYPES,
  TASK_ASSIGNMENT_ROLES,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '@/modules/tasks/task.constants';

import { createdAt, deletedAt, ts, updatedAt } from '../_columns';
import { platformStaff } from './platform-staff';

const toSqlList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

// scope: primary
export const platformTasks = pgTable(
  'PlatformTask',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').notNull().default('TODO'),
    priority: text('priority').notNull().default('MEDIUM'),
    visibility: text('visibility').notNull().default('PLATFORM'),

    isAllDay: boolean('isAllDay').notNull().default(true),
    startDate: date('startDate', { mode: 'string' }),
    dueDate: date('dueDate', { mode: 'string' }),
    startsAt: ts('startsAt'),
    endsAt: ts('endsAt'),
    timezone: text('timezone'),

    estimatedMinutes: integer('estimatedMinutes'),

    createdByStaffId: uuid('createdByStaffId')
      .notNull()
      .references(() => platformStaff.id),
    updatedByStaffId: uuid('updatedByStaffId')
      .notNull()
      .references(() => platformStaff.id),
    completedByStaffId: uuid('completedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    completedAt: ts('completedAt'),

    version: integer('version').notNull().default(1),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    index('PlatformTask_status_dueDate_idx')
      .on(table.status, table.dueDate)
      .where(isNull(table.deletedAt)),
    index('PlatformTask_dueDate_idx').on(table.dueDate).where(isNull(table.deletedAt)),
    index('PlatformTask_startsAt_idx').on(table.startsAt).where(isNull(table.deletedAt)),
    index('PlatformTask_createdByStaffId_idx').on(table.createdByStaffId),
    check('PlatformTask_title_len_check', sql`char_length(${table.title}) BETWEEN 1 AND 200`),
    check(
      'PlatformTask_status_check',
      sql`${table.status} IN (${sql.raw(toSqlList(TASK_STATUSES))})`,
    ),
    check(
      'PlatformTask_priority_check',
      sql`${table.priority} IN (${sql.raw(toSqlList(TASK_PRIORITIES))})`,
    ),
    check(
      'PlatformTask_visibility_check',
      sql`${table.visibility} IN (${sql.raw(toSqlList(PLATFORM_TASK_VISIBILITIES))})`,
    ),
    check(
      'PlatformTask_schedule_mode_check',
      sql`(
        (${table.isAllDay} = true AND ${table.startsAt} IS NULL AND ${table.endsAt} IS NULL)
        OR
        (${table.isAllDay} = false AND ${table.startsAt} IS NOT NULL AND ${table.timezone} IS NOT NULL AND ${table.startDate} IS NULL AND ${table.dueDate} IS NULL)
      )`,
    ),
    check(
      'PlatformTask_date_order_check',
      sql`(${table.startDate} IS NULL OR ${table.dueDate} IS NULL OR ${table.dueDate} >= ${table.startDate})`,
    ),
    check(
      'PlatformTask_ts_order_check',
      sql`(${table.startsAt} IS NULL OR ${table.endsAt} IS NULL OR ${table.endsAt} >= ${table.startsAt})`,
    ),
  ],
);

// scope: primary
export const platformTaskAssignees = pgTable(
  'PlatformTaskAssignee',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    taskId: uuid('taskId')
      .notNull()
      .references(() => platformTasks.id, { onDelete: 'cascade' }),
    staffId: uuid('staffId')
      .notNull()
      .references(() => platformStaff.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('PRIMARY'),
    assignedByStaffId: uuid('assignedByStaffId')
      .notNull()
      .references(() => platformStaff.id),
    assignedAt: ts('assignedAt').notNull().defaultNow(),
    removedAt: ts('removedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('PlatformTaskAssignee_active_task_staff_unique')
      .on(table.taskId, table.staffId)
      .where(isNull(table.removedAt)),
    uniqueIndex('PlatformTaskAssignee_active_primary_unique')
      .on(table.taskId)
      .where(sql`${table.role} = 'PRIMARY' AND ${table.removedAt} IS NULL`),
    index('PlatformTaskAssignee_staffId_active_idx')
      .on(table.staffId)
      .where(isNull(table.removedAt)),
    check(
      'PlatformTaskAssignee_role_check',
      sql`${table.role} IN (${sql.raw(toSqlList(TASK_ASSIGNMENT_ROLES))})`,
    ),
  ],
);

// scope: primary
export const platformTaskComments = pgTable(
  'PlatformTaskComment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    taskId: uuid('taskId')
      .notNull()
      .references(() => platformTasks.id, { onDelete: 'cascade' }),
    authorStaffId: uuid('authorStaffId')
      .notNull()
      .references(() => platformStaff.id),
    body: text('body').notNull(),
    editedAt: ts('editedAt'),
    deletedAt: deletedAt(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('PlatformTaskComment_taskId_createdAt_idx').on(table.taskId, table.createdAt)],
);

// scope: primary
export const platformTaskActivities = pgTable(
  'PlatformTaskActivity',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    taskId: uuid('taskId')
      .notNull()
      .references(() => platformTasks.id, { onDelete: 'cascade' }),
    actorType: text('actorType').notNull().default('STAFF'),
    actorStaffId: uuid('actorStaffId').references(() => platformStaff.id, { onDelete: 'set null' }),
    eventType: text('eventType').notNull(),
    oldValue: jsonb('oldValue').$type<Record<string, unknown> | null>(),
    newValue: jsonb('newValue').$type<Record<string, unknown> | null>(),
    requestId: text('requestId'),
    createdAt: createdAt(),
  },
  (table) => [
    index('PlatformTaskActivity_taskId_createdAt_idx').on(table.taskId, table.createdAt),
    check(
      'PlatformTaskActivity_actorType_check',
      sql`${table.actorType} IN (${sql.raw(toSqlList(TASK_ACTIVITY_ACTOR_TYPES))})`,
    ),
  ],
);

export type PlatformTask = typeof platformTasks.$inferSelect;
export type NewPlatformTask = typeof platformTasks.$inferInsert;
export type PlatformTaskAssignee = typeof platformTaskAssignees.$inferSelect;
export type PlatformTaskComment = typeof platformTaskComments.$inferSelect;
export type PlatformTaskActivity = typeof platformTaskActivities.$inferSelect;
