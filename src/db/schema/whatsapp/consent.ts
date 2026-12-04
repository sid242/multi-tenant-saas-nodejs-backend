import { foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppConsentPurposeEnum, whatsAppConsentStatusEnum } from '../enums';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';
import { whatsAppContacts } from './contacts';

// scope: tenant
export const whatsAppContactConsents = pgTable(
  'WhatsAppContactConsent',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contactId')
      .notNull()
      .references(() => whatsAppContacts.id, { onDelete: 'cascade' }),
    purpose: whatsAppConsentPurposeEnum('purpose').notNull(),
    status: whatsAppConsentStatusEnum('status').notNull().default('OPTED_IN'),
    consentSource: text('consentSource').notNull().default('DIRECT'),
    policyVersion: text('policyVersion').default('v1.0'),
    consentedAt: ts('consentedAt').notNull().defaultNow(),
    revokedAt: ts('revokedAt'),
    evidenceReference: text('evidenceReference'),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'WhatsAppConsent_tenant_contact_fk',
      columns: [table.tenantId, table.contactId],
      foreignColumns: [whatsAppContacts.tenantId, whatsAppContacts.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'WhatsAppConsent_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'WhatsAppConsent_tenant_updater_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    index('WhatsAppConsent_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('WhatsAppConsent_tenant_updater_idx').on(table.tenantId, table.updatedByMemberId),
    uniqueIndex('WhatsAppContactConsent_contact_purpose_idx').on(
      table.tenantId,
      table.contactId,
      table.purpose,
    ),
    index('WhatsAppContactConsent_tenantId_idx').on(table.tenantId),
    index('WhatsAppContactConsent_contactId_idx').on(table.contactId),
  ],
);

export type WhatsAppContactConsentRecord = typeof whatsAppContactConsents.$inferSelect;
export type NewWhatsAppContactConsentRecord = typeof whatsAppContactConsents.$inferInsert;
