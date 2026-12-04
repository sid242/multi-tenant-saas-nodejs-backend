import { foreignKey, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppCampaignStatusEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';
import { whatsAppTemplates } from './templates';

// scope: tenant
export const whatsAppCampaigns = pgTable(
  'WhatsAppCampaign',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    templateId: uuid('templateId')
      .notNull()
      .references(() => whatsAppTemplates.id, { onDelete: 'cascade' }),
    phoneNumberId: text('phoneNumberId').notNull(),
    status: whatsAppCampaignStatusEnum('status').notNull().default('DRAFT'),
    scheduledAt: ts('scheduledAt'),
    totalRecipients: integer('totalRecipients').notNull().default(0),
    acceptedCount: integer('acceptedCount').notNull().default(0),
    deliveredCount: integer('deliveredCount').notNull().default(0),
    readCount: integer('readCount').notNull().default(0),
    failedCount: integer('failedCount').notNull().default(0),
    createdBy: uuid('createdBy').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('WhatsAppCampaign_tenant_id_unique').on(table.tenantId, table.id),
    foreignKey({
      name: 'WhatsAppCampaign_tenant_template_fk',
      columns: [table.tenantId, table.templateId],
      foreignColumns: [whatsAppTemplates.tenantId, whatsAppTemplates.id],
    }).onDelete('cascade'),
    index('WhatsAppCampaign_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('WhatsAppCampaign_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'WhatsAppCampaign_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'WhatsAppCampaign_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('WhatsAppCampaign_tenant_status_created_idx').on(
      table.tenantId,
      table.status,
      table.createdAt,
    ),
    index('WhatsAppCampaign_tenantId_idx').on(table.tenantId),
    index('WhatsAppCampaign_templateId_idx').on(table.templateId),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'WhatsAppCampaign_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type WhatsAppCampaignRecord = typeof whatsAppCampaigns.$inferSelect;
export type NewWhatsAppCampaignRecord = typeof whatsAppCampaigns.$inferInsert;
