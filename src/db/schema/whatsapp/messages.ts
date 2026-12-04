import { sql } from 'drizzle-orm';
import { foreignKey, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import {
  whatsAppMessageDirectionEnum,
  whatsAppMessageInternalStatusEnum,
  whatsAppMessageTypeEnum,
} from '../enums';
import { tenants } from '../tenancy/tenants';
import { whatsAppContacts } from './contacts';
import { whatsAppConversations } from './conversations';
import { whatsAppTemplates } from './templates';

// scope: tenant
export const whatsAppMessages = pgTable(
  'WhatsAppMessage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phoneNumberId: text('phoneNumberId').notNull(),
    contactId: uuid('contactId')
      .notNull()
      .references(() => whatsAppContacts.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversationId').references(() => whatsAppConversations.id, {
      onDelete: 'set null',
    }),
    direction: whatsAppMessageDirectionEnum('direction').notNull(),
    messageType: whatsAppMessageTypeEnum('messageType').notNull(),
    templateId: uuid('templateId').references(() => whatsAppTemplates.id, {
      onDelete: 'set null',
    }),
    providerMessageId: text('providerMessageId'),
    idempotencyKey: text('idempotencyKey'),
    body: text('body'),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    providerStatus: text('providerStatus'),
    internalStatus: whatsAppMessageInternalStatusEnum('internalStatus').notNull().default('QUEUED'),
    errorCode: text('errorCode'),
    errorMessage: text('errorMessage'),
    scheduledAt: ts('scheduledAt'),
    acceptedAt: ts('acceptedAt'),
    sentAt: ts('sentAt'),
    deliveredAt: ts('deliveredAt'),
    readAt: ts('readAt'),
    failedAt: ts('failedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('WhatsAppMessage_tenant_id_unique').on(table.tenantId, table.id),
    foreignKey({
      name: 'WhatsAppMessage_tenant_conversation_fk',
      columns: [table.tenantId, table.conversationId],
      foreignColumns: [whatsAppConversations.tenantId, whatsAppConversations.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'WhatsAppMessage_tenant_contact_fk',
      columns: [table.tenantId, table.contactId],
      foreignColumns: [whatsAppContacts.tenantId, whatsAppContacts.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'WhatsAppMessage_tenant_template_fk',
      columns: [table.tenantId, table.templateId],
      foreignColumns: [whatsAppTemplates.tenantId, whatsAppTemplates.id],
    }).onDelete('set null'),
    uniqueIndex('WhatsAppMessage_tenant_idempotency_idx')
      .on(table.tenantId, table.idempotencyKey)
      .where(sql`"idempotencyKey" IS NOT NULL`),
    index('WhatsAppMessage_providerMessageId_idx').on(table.providerMessageId),
    index('WhatsAppMessage_templateId_idx').on(table.templateId),
    index('WhatsAppMessage_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('WhatsAppMessage_tenant_contact_created_idx').on(
      table.tenantId,
      table.contactId,
      table.createdAt,
    ),
    index('WhatsAppMessage_tenant_conversation_created_idx').on(
      table.tenantId,
      table.conversationId,
      table.createdAt,
    ),
    index('WhatsAppMessage_tenant_status_created_idx').on(
      table.tenantId,
      table.internalStatus,
      table.createdAt,
    ),
  ],
);

export type WhatsAppMessageRecord = typeof whatsAppMessages.$inferSelect;
export type NewWhatsAppMessageRecord = typeof whatsAppMessages.$inferInsert;
