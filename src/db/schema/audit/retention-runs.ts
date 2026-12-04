import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { tenants } from '../tenancy/tenants';

// scope: primary
export const auditRetentionRuns = pgTable(
  'AuditRetentionRun',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    cutoffDate: ts('cutoffDate').notNull(),
    rowsArchived: integer('rowsArchived').notNull().default(0),
    rowsPurged: integer('rowsPurged').notNull().default(0),
    archiveS3Key: text('archiveS3Key'),
    archiveSha256: text('archiveSha256'),
    status: text('status').notNull().default('PENDING'), // PENDING | COMPLETED | FAILED
    error: text('error'),
    startedAt: ts('startedAt').notNull().defaultNow(),
    completedAt: ts('completedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('AuditRetentionRun_tenantId_startedAt_idx').on(table.tenantId, table.startedAt),
    check(
      'AuditRetentionRun_status_check',
      sql`${table.status} IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')`,
    ),
  ],
);

export type AuditRetentionRun = typeof auditRetentionRuns.$inferSelect;
export type NewAuditRetentionRun = typeof auditRetentionRuns.$inferInsert;
