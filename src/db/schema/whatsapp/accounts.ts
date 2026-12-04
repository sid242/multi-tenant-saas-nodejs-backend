import { foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppAccountStatusEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const whatsAppBusinessAccounts = pgTable(
  'WhatsAppBusinessAccount',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    wabaId: text('wabaId').notNull(),
    businessId: text('businessId'),
    displayName: text('displayName').notNull(),
    encryptedAccessToken: text('encryptedAccessToken').notNull(),
    tokenKeyVersion: text('tokenKeyVersion').notNull().default('default'),
    tokenExpiresAt: ts('tokenExpiresAt'),
    connectionStatus: whatsAppAccountStatusEnum('connectionStatus')
      .notNull()
      .default('NOT_CONNECTED'),
    connectedByMemberId: uuid('connectedByMemberId'),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    connectedBy: uuid('connectedBy').references(() => users.id, { onDelete: 'set null' }),
    connectedAt: ts('connectedAt'),
    disconnectedAt: ts('disconnectedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('WhatsAppBusinessAccount_tenant_id_unique').on(table.tenantId, table.id),
    index('WhatsAppBusinessAccount_tenant_actor_idx').on(table.tenantId, table.connectedByMemberId),
    index('WhatsAppBusinessAccount_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('WhatsAppBusinessAccount_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('WhatsAppBusinessAccount_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'WhatsAppBusinessAccount_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'WhatsAppBusinessAccount_tenant_updater_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'WhatsAppBusinessAccount_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppBusinessAccount_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppBusinessAccount_tenant_actor_fk',
      columns: [table.tenantId, table.connectedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    uniqueIndex('WhatsAppBusinessAccount_tenant_waba_idx').on(table.tenantId, table.wabaId),
    index('WhatsAppBusinessAccount_tenantId_idx').on(table.tenantId),
    index('WhatsAppBusinessAccount_wabaId_idx').on(table.wabaId),
  ],
);

export type WhatsAppBusinessAccountRecord = typeof whatsAppBusinessAccounts.$inferSelect;
export type NewWhatsAppBusinessAccountRecord = typeof whatsAppBusinessAccounts.$inferInsert;
