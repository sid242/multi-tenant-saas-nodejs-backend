import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppScheduledMessageStatusEnum } from '../enums';
import { tenants } from '../tenancy/tenants';
import { whatsAppMessages } from './messages';

// scope: tenant
export const whatsAppScheduledMessages = pgTable(
  'WhatsAppScheduledMessage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    messageId: uuid('messageId')
      .notNull()
      .references(() => whatsAppMessages.id, { onDelete: 'cascade' }),
    scheduledAt: ts('scheduledAt').notNull(),
    timezone: text('timezone').notNull().default('UTC'),
    status: whatsAppScheduledMessageStatusEnum('status').notNull().default('SCHEDULED'),
    queueJobId: text('queueJobId'),
    cancelledAt: ts('cancelledAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('WhatsAppScheduled_tenant_status_sched_idx').on(
      table.tenantId,
      table.status,
      table.scheduledAt,
    ),
    index('WhatsAppScheduled_messageId_idx').on(table.messageId),
  ],
);

export type WhatsAppScheduledMessageRecord = typeof whatsAppScheduledMessages.$inferSelect;
export type NewWhatsAppScheduledMessageRecord = typeof whatsAppScheduledMessages.$inferInsert;
