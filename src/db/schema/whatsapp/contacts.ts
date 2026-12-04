import { foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { departments, shifts } from '../org/structures';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const whatsAppContacts = pgTable(
  'WhatsAppContact',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phoneNumber: text('phoneNumber').notNull(),
    waId: text('waId'),
    displayName: text('displayName'),
    createdByMemberId: uuid('createdByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'WhatsAppContact_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'WhatsAppContact_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppContact_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('WhatsAppContact_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('WhatsAppContact_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('WhatsAppContact_tenant_shift_idx').on(table.tenantId, table.shiftId),
    uniqueIndex('WhatsAppContact_tenant_id_unique').on(table.tenantId, table.id),
    uniqueIndex('WhatsAppContact_tenant_phone_idx').on(table.tenantId, table.phoneNumber),
    index('WhatsAppContact_tenantId_idx').on(table.tenantId),
    index('WhatsAppContact_waId_idx').on(table.waId),
  ],
);

export type WhatsAppContactRecord = typeof whatsAppContacts.$inferSelect;
export type NewWhatsAppContactRecord = typeof whatsAppContacts.$inferInsert;
