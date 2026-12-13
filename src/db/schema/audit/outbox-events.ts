import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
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
    claimToken: text('claimToken'),
    leaseExpiresAt: ts('leaseExpiresAt'),
    nextAttemptAt: ts('nextAttemptAt'),
    lastError: text('lastError'),
    processedAt: ts('processedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('OutboxEvent_status_createdAt_idx').on(table.status, table.createdAt),
    index('OutboxEvent_tenantId_status_idx').on(table.tenantId, table.status),
    index('OutboxEvent_eventType_idx').on(table.eventType),
    index('OutboxEvent_pending_nextAttemptAt_idx')
      .on(table.nextAttemptAt)
      .where(sql`${table.status} = 'PENDING'`),
    index('OutboxEvent_processing_leaseExpiresAt_idx')
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'PROCESSING'`),
  ],
);

export type OutboxEvent = typeof outboxEvents.$inferSelect;
export type NewOutboxEvent = typeof outboxEvents.$inferInsert;
