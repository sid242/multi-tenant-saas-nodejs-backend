import { bigint, foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { tenants } from '../tenancy/tenants';
import { whatsAppMessages } from './messages';

// scope: tenant
export const whatsAppMessageAttachments = pgTable(
  'WhatsAppMessageAttachment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    messageId: uuid('messageId')
      .notNull()
      .references(() => whatsAppMessages.id, { onDelete: 'cascade' }),
    storageKey: text('storageKey').notNull(),
    providerMediaId: text('providerMediaId'),
    mimeType: text('mimeType').notNull(),
    filename: text('filename').notNull(),
    sizeBytes: bigint('sizeBytes', { mode: 'number' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'WhatsAppMessageAttachment_tenant_message_fk',
      columns: [table.tenantId, table.messageId],
      foreignColumns: [whatsAppMessages.tenantId, whatsAppMessages.id],
    }).onDelete('cascade'),
    uniqueIndex('WhatsAppMessageAttachment_tenant_storage_unique').on(
      table.tenantId,
      table.storageKey,
    ),
    index('WhatsAppAttachment_messageId_idx').on(table.messageId),
    index('WhatsAppAttachment_tenantId_idx').on(table.tenantId),
    index('WhatsAppAttachment_providerMediaId_idx').on(table.providerMediaId),
  ],
);

export type WhatsAppMessageAttachmentRecord = typeof whatsAppMessageAttachments.$inferSelect;
export type NewWhatsAppMessageAttachmentRecord = typeof whatsAppMessageAttachments.$inferInsert;
