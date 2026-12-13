import { isNull, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  TASK_ACTIVITY_ACTOR_TYPES,
  TASK_ASSIGNMENT_ROLES,
  TASK_PRIORITIES,
  TASK_REMINDER_STATUSES,
  TASK_STATUSES,
  TASK_VISIBILITIES,
} from '@/modules/tasks/task.constants';

import { createdAt, deletedAt, ts, updatedAt } from '../_columns';
import { departments } from '../org/structures';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

const toSqlList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

// scope: tenant
export const tenantTasks = pgTable(
  'Task',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').notNull().default('TODO'),
    priority: text('priority').notNull().default('MEDIUM'),
    visibility: text('visibility').notNull().default('WORKSPACE'),
    departmentId: uuid('departmentId'),

    isAllDay: boolean('isAllDay').notNull().default(true),
    startDate: date('startDate', { mode: 'string' }),
    dueDate: date('dueDate', { mode: 'string' }),
    startsAt: ts('startsAt'),
    endsAt: ts('endsAt'),
    timezone: text('timezone'),

    estimatedMinutes: integer('estimatedMinutes'),
    parentTaskId: uuid('parentTaskId'),

    createdByMemberId: uuid('createdByMemberId').notNull(),
    updatedByMemberId: uuid('updatedByMemberId').notNull(),
    completedByMemberId: uuid('completedByMemberId'),
    completedAt: ts('completedAt'),

    version: integer('version').notNull().default(1),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex('Task_tenantId_id_unique').on(table.tenantId, table.id),
    index('Task_tenantId_status_dueDate_idx')
      .on(table.tenantId, table.status, table.dueDate)
      .where(isNull(table.deletedAt)),
    index('Task_tenantId_dueDate_idx')
      .on(table.tenantId, table.dueDate)
      .where(isNull(table.deletedAt)),
    index('Task_tenantId_startsAt_idx')
      .on(table.tenantId, table.startsAt)
      .where(isNull(table.deletedAt)),
    index('Task_tenantId_createdByMemberId_idx').on(table.tenantId, table.createdByMemberId),
    index('Task_tenantId_departmentId_idx').on(table.tenantId, table.departmentId),
    foreignKey({
      name: 'Task_tenantId_departmentId_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'Task_tenantId_createdByMemberId_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
    foreignKey({
      name: 'Task_tenantId_updatedByMemberId_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
    foreignKey({
      name: 'Task_tenantId_completedByMemberId_fk',
      columns: [table.tenantId, table.completedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'Task_tenantId_parentTaskId_fk',
      columns: [table.tenantId, table.parentTaskId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('set null'),
    check('Task_title_len_check', sql`char_length(${table.title}) BETWEEN 1 AND 200`),
    check('Task_status_check', sql`${table.status} IN (${sql.raw(toSqlList(TASK_STATUSES))})`),
    check(
      'Task_priority_check',
      sql`${table.priority} IN (${sql.raw(toSqlList(TASK_PRIORITIES))})`,
    ),
    check(
      'Task_visibility_check',
      sql`${table.visibility} IN (${sql.raw(toSqlList(TASK_VISIBILITIES))})`,
    ),
    check(
      'Task_schedule_mode_check',
      sql`(
        (${table.isAllDay} = true AND ${table.startsAt} IS NULL AND ${table.endsAt} IS NULL)
        OR
        (${table.isAllDay} = false AND ${table.startsAt} IS NOT NULL AND ${table.timezone} IS NOT NULL AND ${table.startDate} IS NULL AND ${table.dueDate} IS NULL)
      )`,
    ),
    check(
      'Task_date_order_check',
      sql`(${table.startDate} IS NULL OR ${table.dueDate} IS NULL OR ${table.dueDate} >= ${table.startDate})`,
    ),
    check(
      'Task_ts_order_check',
      sql`(${table.startsAt} IS NULL OR ${table.endsAt} IS NULL OR ${table.endsAt} >= ${table.startsAt})`,
    ),
  ],
);

// scope: tenant
export const tenantTaskAssignees = pgTable(
  'TaskAssignee',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    memberId: uuid('memberId').notNull(),
    role: text('role').notNull().default('PRIMARY'),
    assignedByMemberId: uuid('assignedByMemberId').notNull(),
    assignedAt: ts('assignedAt').notNull().defaultNow(),
    removedAt: ts('removedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('TaskAssignee_active_task_member_unique')
      .on(table.tenantId, table.taskId, table.memberId)
      .where(isNull(table.removedAt)),
    uniqueIndex('TaskAssignee_active_primary_unique')
      .on(table.tenantId, table.taskId)
      .where(sql`${table.role} = 'PRIMARY' AND ${table.removedAt} IS NULL`),
    index('TaskAssignee_tenantId_memberId_active_idx')
      .on(table.tenantId, table.memberId)
      .where(isNull(table.removedAt)),
    foreignKey({
      name: 'TaskAssignee_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskAssignee_tenantId_memberId_fk',
      columns: [table.tenantId, table.memberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskAssignee_tenantId_assignedByMemberId_fk',
      columns: [table.tenantId, table.assignedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
    check(
      'TaskAssignee_role_check',
      sql`${table.role} IN (${sql.raw(toSqlList(TASK_ASSIGNMENT_ROLES))})`,
    ),
  ],
);

// scope: tenant
export const tenantTaskComments = pgTable(
  'TaskComment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    authorMemberId: uuid('authorMemberId').notNull(),
    body: text('body').notNull(),
    editedAt: ts('editedAt'),
    deletedAt: deletedAt(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('TaskComment_tenantId_taskId_createdAt_idx').on(
      table.tenantId,
      table.taskId,
      table.createdAt,
    ),
    foreignKey({
      name: 'TaskComment_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskComment_tenantId_authorMemberId_fk',
      columns: [table.tenantId, table.authorMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
  ],
);

// scope: tenant
export const tenantTaskActivities = pgTable(
  'TaskActivity',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    actorType: text('actorType').notNull().default('USER'),
    actorMemberId: uuid('actorMemberId'),
    impersonatorUserId: uuid('impersonatorUserId'),
    eventType: text('eventType').notNull(),
    oldValue: jsonb('oldValue').$type<Record<string, unknown> | null>(),
    newValue: jsonb('newValue').$type<Record<string, unknown> | null>(),
    requestId: text('requestId'),
    createdAt: createdAt(),
  },
  (table) => [
    index('TaskActivity_tenantId_taskId_createdAt_idx').on(
      table.tenantId,
      table.taskId,
      table.createdAt,
    ),
    foreignKey({
      name: 'TaskActivity_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskActivity_tenantId_actorMemberId_fk',
      columns: [table.tenantId, table.actorMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    check(
      'TaskActivity_actorType_check',
      sql`${table.actorType} IN (${sql.raw(toSqlList(TASK_ACTIVITY_ACTOR_TYPES))})`,
    ),
  ],
);

export type TenantTask = typeof tenantTasks.$inferSelect;
export type NewTenantTask = typeof tenantTasks.$inferInsert;
export type TenantTaskAssignee = typeof tenantTaskAssignees.$inferSelect;
export type TenantTaskComment = typeof tenantTaskComments.$inferSelect;
export type TenantTaskActivity = typeof tenantTaskActivities.$inferSelect;

// ==========================================
// v1.1 Tables: Labels, Watchers, Attachments, Checklists, Reminders
// ==========================================

// scope: tenant
export const tenantTaskLabels = pgTable(
  'TaskLabel',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color'),
    createdByMemberId: uuid('createdByMemberId').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex('TaskLabel_tenantId_id_unique').on(table.tenantId, table.id),
    uniqueIndex('TaskLabel_tenantId_name_active_unique')
      .on(table.tenantId, sql`lower(${table.name})`)
      .where(isNull(table.deletedAt)),
    foreignKey({
      name: 'TaskLabel_tenantId_createdByMemberId_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
    check('TaskLabel_name_len_check', sql`char_length(${table.name}) BETWEEN 1 AND 60`),
  ],
);

// scope: tenant
export const tenantTaskLabelAssignments = pgTable(
  'TaskLabelAssignment',
  {
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    labelId: uuid('labelId').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.taskId, table.labelId],
      name: 'TaskLabelAssignment_pkey',
    }),
    index('TaskLabelAssignment_tenantId_labelId_idx').on(table.tenantId, table.labelId),
    foreignKey({
      name: 'TaskLabelAssignment_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskLabelAssignment_tenantId_labelId_fk',
      columns: [table.tenantId, table.labelId],
      foreignColumns: [tenantTaskLabels.tenantId, tenantTaskLabels.id],
    }).onDelete('cascade'),
  ],
);

// scope: tenant
export const tenantTaskWatchers = pgTable(
  'TaskWatcher',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    memberId: uuid('memberId').notNull(),
    addedByMemberId: uuid('addedByMemberId').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('TaskWatcher_tenant_task_member_unique').on(
      table.tenantId,
      table.taskId,
      table.memberId,
    ),
    foreignKey({
      name: 'TaskWatcher_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskWatcher_tenantId_memberId_fk',
      columns: [table.tenantId, table.memberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskWatcher_tenantId_addedByMemberId_fk',
      columns: [table.tenantId, table.addedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
  ],
);

// scope: tenant
export const tenantTaskAttachments = pgTable(
  'TaskAttachment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    fileId: uuid('fileId'),
    uploadedByMemberId: uuid('uploadedByMemberId').notNull(),
    fileName: text('fileName').notNull(),
    mimeType: text('mimeType').notNull(),
    fileSize: bigint('fileSize', { mode: 'number' }).notNull(),
    createdAt: createdAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    index('TaskAttachment_tenantId_taskId_idx')
      .on(table.tenantId, table.taskId)
      .where(isNull(table.deletedAt)),
    foreignKey({
      name: 'TaskAttachment_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskAttachment_tenantId_uploadedByMemberId_fk',
      columns: [table.tenantId, table.uploadedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }),
  ],
);

// scope: tenant
export const tenantTaskChecklistItems = pgTable(
  'TaskChecklistItem',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    title: text('title').notNull(),
    isCompleted: boolean('isCompleted').notNull().default(false),
    position: integer('position').notNull().default(0),
    completedByMemberId: uuid('completedByMemberId'),
    completedAt: ts('completedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('TaskChecklistItem_tenantId_taskId_pos_idx').on(
      table.tenantId,
      table.taskId,
      table.position,
    ),
    foreignKey({
      name: 'TaskChecklistItem_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskChecklistItem_tenantId_completedByMemberId_fk',
      columns: [table.tenantId, table.completedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    check('TaskChecklistItem_title_len_check', sql`char_length(${table.title}) BETWEEN 1 AND 200`),
  ],
);

// scope: tenant
export const tenantTaskReminders = pgTable(
  'TaskReminder',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('taskId').notNull(),
    recipientMemberId: uuid('recipientMemberId').notNull(),
    remindAt: ts('remindAt').notNull(),
    channel: text('channel').notNull().default('IN_APP'),
    status: text('status').notNull().default('PENDING'),
    dedupeKey: text('dedupeKey').notNull(),
    attempts: integer('attempts').notNull().default(0),
    claimToken: text('claimToken'),
    leaseExpiresAt: ts('leaseExpiresAt'),
    nextAttemptAt: ts('nextAttemptAt'),
    sentAt: ts('sentAt'),
    cancelledAt: ts('cancelledAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('TaskReminder_pending_remindAt_idx')
      .on(table.remindAt)
      .where(sql`${table.status} = 'PENDING'`),
    index('TaskReminder_processing_leaseExpiresAt_idx')
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'PROCESSING'`),
    index('TaskReminder_tenantId_taskId_idx').on(table.tenantId, table.taskId),
    uniqueIndex('TaskReminder_dedupeKey_unique').on(table.dedupeKey),
    foreignKey({
      name: 'TaskReminder_tenantId_taskId_fk',
      columns: [table.tenantId, table.taskId],
      foreignColumns: [tenantTasks.tenantId, tenantTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'TaskReminder_tenantId_recipientMemberId_fk',
      columns: [table.tenantId, table.recipientMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('cascade'),
    check(
      'TaskReminder_status_check',
      sql`${table.status} IN (${sql.raw(toSqlList(TASK_REMINDER_STATUSES))})`,
    ),
    check('TaskReminder_channel_check', sql`${table.channel} IN ('IN_APP', 'EMAIL')`),
  ],
);

export type TenantTaskLabel = typeof tenantTaskLabels.$inferSelect;
export type TenantTaskWatcher = typeof tenantTaskWatchers.$inferSelect;
export type TenantTaskAttachment = typeof tenantTaskAttachments.$inferSelect;
export type TenantTaskChecklistItem = typeof tenantTaskChecklistItems.$inferSelect;
export type TenantTaskReminder = typeof tenantTaskReminders.$inferSelect;
