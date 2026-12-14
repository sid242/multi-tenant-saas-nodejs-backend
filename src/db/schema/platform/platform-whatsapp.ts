import { boolean, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import {
  whatsAppAccountStatusEnum,
  whatsAppMessageInternalStatusEnum,
  whatsAppMessageTypeEnum,
  whatsAppTemplateCategoryEnum,
  whatsAppTemplateStatusEnum,
} from '../enums';
import { platformStaff } from './platform-staff';

// scope: primary
export const platformWhatsAppAccounts = pgTable(
  'PlatformWhatsAppAccount',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    wabaId: text('wabaId').notNull(),
    businessId: text('businessId'),
    displayName: text('displayName').notNull(),
    encryptedAccessToken: text('encryptedAccessToken').notNull(),
    tokenKeyVersion: text('tokenKeyVersion').notNull().default('default'),
    tokenExpiresAt: ts('tokenExpiresAt'),
    connectionStatus: whatsAppAccountStatusEnum('connectionStatus')
      .notNull()
      .default('NOT_CONNECTED'),
    connectedById: uuid('connectedById').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    connectedAt: ts('connectedAt'),
    disconnectedAt: ts('disconnectedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('PlatformWhatsAppAccount_wabaId_unique').on(table.wabaId),
    index('PlatformWhatsAppAccount_status_idx').on(table.connectionStatus),
  ],
);

// scope: primary
export const platformWhatsAppPhoneNumbers = pgTable(
  'PlatformWhatsAppPhoneNumber',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessAccountId: uuid('businessAccountId')
      .notNull()
      .references(() => platformWhatsAppAccounts.id, { onDelete: 'cascade' }),
    metaPhoneNumberId: text('metaPhoneNumberId').notNull(),
    displayPhoneNumber: text('displayPhoneNumber').notNull(),
    verifiedName: text('verifiedName'),
    qualityRating: text('qualityRating'),
    messagingLimitTier: text('messagingLimitTier'),
    isDefault: boolean('isDefault').notNull().default(false),
    status: text('status').notNull().default('CONNECTED'),
    lastSyncedAt: ts('lastSyncedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('PlatformWhatsAppPhoneNumber_metaId_unique').on(table.metaPhoneNumberId),
    index('PlatformWhatsAppPhoneNumber_accountId_idx').on(table.businessAccountId),
  ],
);

// scope: primary
export const platformWhatsAppTemplates = pgTable(
  'PlatformWhatsAppTemplate',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessAccountId: uuid('businessAccountId')
      .notNull()
      .references(() => platformWhatsAppAccounts.id, { onDelete: 'cascade' }),
    metaTemplateId: text('metaTemplateId'),
    name: text('name').notNull(),
    category: whatsAppTemplateCategoryEnum('category').notNull(),
    language: text('language').notNull().default('en'),
    components: jsonb('components').$type<Record<string, unknown>[]>().notNull().default([]),
    status: whatsAppTemplateStatusEnum('status').notNull().default('DRAFT'),
    rejectionReason: text('rejectionReason'),
    qualityRating: text('qualityRating'),
    submittedAt: ts('submittedAt'),
    approvedAt: ts('approvedAt'),
    lastSyncedAt: ts('lastSyncedAt'),
    createdById: uuid('createdById').references(() => platformStaff.id, { onDelete: 'set null' }),
    updatedById: uuid('updatedById').references(() => platformStaff.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('PlatformWhatsAppTemplate_account_name_lang_unique').on(
      table.businessAccountId,
      table.name,
      table.language,
    ),
    index('PlatformWhatsAppTemplate_accountId_idx').on(table.businessAccountId),
    index('PlatformWhatsAppTemplate_status_idx').on(table.status),
  ],
);

// scope: primary
export const platformWhatsAppMessages = pgTable(
  'PlatformWhatsAppMessage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessAccountId: uuid('businessAccountId')
      .notNull()
      .references(() => platformWhatsAppAccounts.id, { onDelete: 'cascade' }),
    phoneNumberId: uuid('phoneNumberId').references(() => platformWhatsAppPhoneNumbers.id, {
      onDelete: 'set null',
    }),
    templateId: uuid('templateId').references(() => platformWhatsAppTemplates.id, {
      onDelete: 'set null',
    }),
    toPhone: text('toPhone').notNull(),
    messageType: whatsAppMessageTypeEnum('messageType').notNull().default('TEMPLATE'),
    bodyPreview: text('bodyPreview'),
    metaMessageId: text('metaMessageId'),
    status: whatsAppMessageInternalStatusEnum('status').notNull().default('QUEUED'),
    errorMessage: text('errorMessage'),
    sentById: uuid('sentById').references(() => platformStaff.id, { onDelete: 'set null' }),
    sentAt: ts('sentAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('PlatformWhatsAppMessage_accountId_idx').on(table.businessAccountId),
    index('PlatformWhatsAppMessage_status_idx').on(table.status),
    index('PlatformWhatsAppMessage_createdAt_idx').on(table.createdAt),
  ],
);

export type PlatformWhatsAppAccount = typeof platformWhatsAppAccounts.$inferSelect;
export type NewPlatformWhatsAppAccount = typeof platformWhatsAppAccounts.$inferInsert;
export type PlatformWhatsAppPhoneNumber = typeof platformWhatsAppPhoneNumbers.$inferSelect;
export type NewPlatformWhatsAppPhoneNumber = typeof platformWhatsAppPhoneNumbers.$inferInsert;
export type PlatformWhatsAppTemplate = typeof platformWhatsAppTemplates.$inferSelect;
export type NewPlatformWhatsAppTemplate = typeof platformWhatsAppTemplates.$inferInsert;
export type PlatformWhatsAppMessage = typeof platformWhatsAppMessages.$inferSelect;
export type NewPlatformWhatsAppMessage = typeof platformWhatsAppMessages.$inferInsert;
