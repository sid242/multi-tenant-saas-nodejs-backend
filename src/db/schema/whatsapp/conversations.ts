import { foreignKey, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppConversationStatusEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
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
    createdByMemberId: uuid('createdByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    status: whatsAppConversationStatusEnum('status').notNull().default('OPEN'),
    lastInboundMessageAt: ts('lastInboundMessageAt'),
    customerServiceWindowExpiresAt: ts('customerServiceWindowExpiresAt'),
    lastMessageAt: ts('lastMessageAt'),
    unreadCount: integer('unreadCount').notNull().default(0),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('WhatsAppConversation_tenant_id_unique').on(table.tenantId, table.id),
    index('WhatsAppConversation_tenant_actor_idx').on(table.tenantId, table.createdByMemberId),
    index('WhatsAppConversation_tenant_assignee_idx').on(table.tenantId, table.assignedMemberId),
    index('WhatsAppConversation_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('WhatsAppConversation_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'WhatsAppConversation_tenant_actor_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'WhatsAppConversation_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppConversation_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppConversation_tenant_contact_fk',
      columns: [table.tenantId, table.contactId],
      foreignColumns: [whatsAppContacts.tenantId, whatsAppContacts.id],
    }).onDelete('cascade'),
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
