import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';

// scope: tenant
export const reportDefinitions = pgTable(
  'ReportDefinition',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type').notNull(), // 'MEMBERS' | 'AUDIT' | 'USAGE' | 'FILES' | 'BILLING' | 'SECURITY'
    filters: jsonb('filters').default({}),
    columns: jsonb('columns').$type<string[]>().default([]),
    format: text('format').notNull().default('CSV'), // 'CSV' | 'JSON'
    schedule: text('schedule'), // optional cron expression
    recipients: jsonb('recipients').$type<string[]>().default([]),
    createdBy: uuid('createdBy').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('ReportDefinition_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('ReportDefinition_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'ReportDefinition_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'ReportDefinition_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('ReportDefinition_tenantId_idx').on(table.tenantId),
    index('ReportDefinition_type_idx').on(table.type),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'ReportDefinition_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type ReportDefinition = typeof reportDefinitions.$inferSelect;
export type NewReportDefinition = typeof reportDefinitions.$inferInsert;

// scope: tenant
export const reportRuns = pgTable(
  'ReportRun',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    definitionId: uuid('definitionId')
      .notNull()
      .references(() => reportDefinitions.id, { onDelete: 'cascade' }),
    requestedByMemberId: uuid('requestedByMemberId'),
    authorizationVersion: text('authorizationVersion'),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED'
    fileKey: text('fileKey'),
    downloadUrl: text('downloadUrl'),
    rowCount: integer('rowCount').notNull().default(0),
    fileSizeBytes: integer('fileSizeBytes').notNull().default(0),
    startedAt: ts('startedAt'),
    finishedAt: ts('finishedAt'),
    error: text('error'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('ReportRun_tenantId_idx').on(table.tenantId),
    index('ReportRun_tenant_requester_idx').on(table.tenantId, table.requestedByMemberId),
    foreignKey({
      name: 'ReportRun_tenant_requester_fk',
      columns: [table.tenantId, table.requestedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    index('ReportRun_definitionId_idx').on(table.definitionId),
    index('ReportRun_status_idx').on(table.status),
    index('ReportRun_createdAt_idx').on(table.createdAt),
    check(
      'ReportRun_status_check',
      sql`${table.status} IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')`,
    ),
  ],
);

export type ReportRun = typeof reportRuns.$inferSelect;
export type NewReportRun = typeof reportRuns.$inferInsert;
