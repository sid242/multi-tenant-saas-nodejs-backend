import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { outboxStatusEnum } from '../enums';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const outboxEvents = pgTable(
  'OutboxEvent',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    eventType: text('eventType').notNull(),
    payload: jsonb('payload').notNull(),
    status: outboxStatusEnum('status').notNull().default('PENDING'),
    retryCount: integer('retryCount').notNull().default(0),
    maxRetries: integer('maxRetries').notNull().default(5),
    lastError: text('lastError'),
    processedAt: ts('processedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('OutboxEvent_status_createdAt_idx').on(table.status, table.createdAt),
    index('OutboxEvent_tenantId_status_idx').on(table.tenantId, table.status),
    index('OutboxEvent_eventType_idx').on(table.eventType),
  ],
);

export type OutboxEvent = typeof outboxEvents.$inferSelect;
export type NewOutboxEvent = typeof outboxEvents.$inferInsert;
