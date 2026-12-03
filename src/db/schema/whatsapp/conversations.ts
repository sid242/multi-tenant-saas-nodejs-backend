import { foreignKey, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppConversationStatusEnum } from '../enums';
import { users } from '../identity/users';
import { tenantMembers, tenants } from '../tenancy/index';
import { whatsAppContacts } from './contacts';

// scope: tenant
export const whatsAppConversations = pgTable(
  'WhatsAppConversation',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phoneNumberId: text('phoneNumberId').notNull(),
    contactId: uuid('contactId')
      .notNull()
      .references(() => whatsAppContacts.id, { onDelete: 'cascade' }),
    assignedStaffId: uuid('assignedStaffId').references(() => users.id, { onDelete: 'set null' }),
    assignedMemberId: uuid('assignedMemberId'),
    status: whatsAppConversationStatusEnum('status').notNull().default('OPEN'),
    lastInboundMessageAt: ts('lastInboundMessageAt'),
    customerServiceWindowExpiresAt: ts('customerServiceWindowExpiresAt'),
    lastMessageAt: ts('lastMessageAt'),
    unreadCount: integer('unreadCount').notNull().default(0),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('WhatsAppConversation_tenant_phone_contact_idx').on(
      table.tenantId,
      table.phoneNumberId,
      table.contactId,
    ),
    index('WhatsAppConversation_tenantId_idx').on(table.tenantId),
    index('WhatsAppConversation_contactId_idx').on(table.contactId),
    index('WhatsAppConversation_status_idx').on(table.tenantId, table.status),
    index('WhatsAppConversation_lastMessageAt_idx').on(table.tenantId, table.lastMessageAt),
    foreignKey({
      columns: [table.tenantId, table.assignedMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'WhatsAppConversation_tenantId_assignedMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type WhatsAppConversationRecord = typeof whatsAppConversations.$inferSelect;
export type NewWhatsAppConversationRecord = typeof whatsAppConversations.$inferInsert;
