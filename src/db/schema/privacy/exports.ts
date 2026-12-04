import { index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { dataExportScopeEnum, dataExportStatusEnum } from '../enums';
import { users } from '../identity/users';
import { tenants } from '../tenancy/tenants';

// scope: primary
export const dataExportRequests = pgTable(
  'DataExportRequest',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    scope: dataExportScopeEnum('scope').notNull().default('USER'),
    status: dataExportStatusEnum('status').notNull().default('PENDING'),
    fileKey: text('fileKey'),
    downloadUrl: text('downloadUrl'),
    fileSizeBytes: integer('fileSizeBytes'),
    errorMessage: text('errorMessage'),
    expiresAt: ts('expiresAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    completedAt: ts('completedAt'),
  },
  (table) => [
    index('DataExportRequest_userId_idx').on(table.userId),
    index('DataExportRequest_tenantId_idx').on(table.tenantId),
    index('DataExportRequest_status_idx').on(table.status),
    index('DataExportRequest_createdAt_idx').on(table.createdAt),
  ],
);

export type DataExportRequest = typeof dataExportRequests.$inferSelect;
export type NewDataExportRequest = typeof dataExportRequests.$inferInsert;
