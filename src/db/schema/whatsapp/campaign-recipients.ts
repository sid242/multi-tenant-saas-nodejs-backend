import { foreignKey, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppCampaignRecipientStatusEnum } from '../enums';
import { tenants } from '../tenancy/tenants';
import { whatsAppCampaigns } from './campaigns';
import { whatsAppContacts } from './contacts';
import { whatsAppMessages } from './messages';

// scope: tenant
export const whatsAppCampaignRecipients = pgTable(
  'WhatsAppCampaignRecipient',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaignId')
      .notNull()
      .references(() => whatsAppCampaigns.id, { onDelete: 'cascade' }),
    contactId: uuid('contactId')
      .notNull()
      .references(() => whatsAppContacts.id, { onDelete: 'cascade' }),
    messageId: uuid('messageId').references(() => whatsAppMessages.id, { onDelete: 'set null' }),
    status: whatsAppCampaignRecipientStatusEnum('status').notNull().default('PENDING'),
    errorCode: text('errorCode'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'WhatsAppCampaignRecipient_tenant_campaign_fk',
      columns: [table.tenantId, table.campaignId],
      foreignColumns: [whatsAppCampaigns.tenantId, whatsAppCampaigns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'WhatsAppCampaignRecipient_tenant_contact_fk',
      columns: [table.tenantId, table.contactId],
      foreignColumns: [whatsAppContacts.tenantId, whatsAppContacts.id],
    }).onDelete('cascade'),
    index('WhatsAppCampaignRecipient_campaign_status_idx').on(table.campaignId, table.status),
    index('WhatsAppCampaignRecipient_tenantId_idx').on(table.tenantId),
    index('WhatsAppCampaignRecipient_contactId_idx').on(table.contactId),
    index('WhatsAppCampaignRecipient_messageId_idx').on(table.messageId),
  ],
);

export type WhatsAppCampaignRecipientRecord = typeof whatsAppCampaignRecipients.$inferSelect;
export type NewWhatsAppCampaignRecipientRecord = typeof whatsAppCampaignRecipients.$inferInsert;
