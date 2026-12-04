import { foreignKey, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppTemplateCategoryEnum, whatsAppTemplateStatusEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';
import { whatsAppBusinessAccounts } from './accounts';

// scope: tenant
export const whatsAppTemplates = pgTable(
  'WhatsAppTemplate',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    businessAccountId: uuid('businessAccountId')
      .notNull()
      .references(() => whatsAppBusinessAccounts.id, { onDelete: 'cascade' }),
    metaTemplateId: text('metaTemplateId'),
    name: text('name').notNull(),
    category: whatsAppTemplateCategoryEnum('category').notNull(),
    language: text('language').notNull().default('en'),
    components: jsonb('components').$type<Record<string, unknown>[]>().notNull().default([]),
    requestedCategory: text('requestedCategory'),
    approvedCategory: text('approvedCategory'),
    status: whatsAppTemplateStatusEnum('status').notNull().default('DRAFT'),
    rejectionReason: text('rejectionReason'),
    qualityRating: text('qualityRating'),
    submittedAt: ts('submittedAt'),
    approvedAt: ts('approvedAt'),
    lastSyncedAt: ts('lastSyncedAt'),
    createdBy: uuid('createdBy').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updatedBy').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('WhatsAppTemplate_tenant_id_unique').on(table.tenantId, table.id),
    foreignKey({
      name: 'WhatsAppTemplate_tenant_account_fk',
      columns: [table.tenantId, table.businessAccountId],
      foreignColumns: [whatsAppBusinessAccounts.tenantId, whatsAppBusinessAccounts.id],
    }).onDelete('cascade'),
    index('WhatsAppTemplate_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('WhatsAppTemplate_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'WhatsAppTemplate_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppTemplate_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    uniqueIndex('WhatsAppTemplate_tenant_waba_name_lang_idx').on(
      table.tenantId,
      table.businessAccountId,
      table.name,
      table.language,
    ),
    index('WhatsAppTemplate_tenantId_idx').on(table.tenantId),
    index('WhatsAppTemplate_businessAccountId_idx').on(table.businessAccountId),
    index('WhatsAppTemplate_status_idx').on(table.tenantId, table.status),
    index('WhatsAppTemplate_metaTemplateId_idx').on(table.metaTemplateId),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'WhatsAppTemplate_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'WhatsAppTemplate_tenantId_updatedByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type WhatsAppTemplateRecord = typeof whatsAppTemplates.$inferSelect;
export type NewWhatsAppTemplateRecord = typeof whatsAppTemplates.$inferInsert;
