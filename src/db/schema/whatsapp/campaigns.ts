import { foreignKey, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppCampaignStatusEnum } from '../enums';
import { users } from '../identity/users';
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
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    index('WhatsAppCampaign_tenant_status_created_idx').on(
      table.tenantId,
      table.status,
      table.createdAt,
    ),
    index('WhatsAppCampaign_tenantId_idx').on(table.tenantId),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'WhatsAppCampaign_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type WhatsAppCampaignRecord = typeof whatsAppCampaigns.$inferSelect;
export type NewWhatsAppCampaignRecord = typeof whatsAppCampaigns.$inferInsert;
