import { index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import {
  emailDeliveryStatusEnum,
  emailTemplateCategoryEnum,
  emailTemplateStatusEnum,
} from '../enums';
import { platformStaff } from './platform-staff';

// scope: primary
export const platformEmailTemplates = pgTable(
  'PlatformEmailTemplate',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    subject: text('subject').notNull(),
    category: emailTemplateCategoryEnum('category').notNull().default('CUSTOM'),
    status: emailTemplateStatusEnum('status').notNull().default('DRAFT'),
    locale: text('locale').notNull().default('en'),
    currentVersion: integer('currentVersion').notNull().default(1),
    lastPublishedAt: ts('lastPublishedAt'),
    description: text('description'),
    senderName: text('senderName'),
    fromEmail: text('fromEmail'),
    replyTo: text('replyTo'),
    htmlContent: text('htmlContent').notNull(),
    designJson: jsonb('designJson'),
    variables: jsonb('variables').$type<string[]>().notNull().default([]),
    createdById: uuid('createdById').references(() => platformStaff.id, { onDelete: 'set null' }),
    updatedById: uuid('updatedById').references(() => platformStaff.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('PlatformEmailTemplate_slug_locale_unique').on(table.slug, table.locale),
    index('PlatformEmailTemplate_status_idx').on(table.status),
    index('PlatformEmailTemplate_category_idx').on(table.category),
  ],
);

// scope: primary
export const platformEmailTemplateVersions = pgTable(
  'PlatformEmailTemplateVersion',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    templateId: uuid('templateId')
      .notNull()
      .references(() => platformEmailTemplates.id, { onDelete: 'cascade' }),
    versionNumber: integer('versionNumber').notNull(),
    subject: text('subject').notNull(),
    htmlContent: text('htmlContent').notNull(),
    designJson: jsonb('designJson'),
    variables: jsonb('variables').$type<string[]>().notNull().default([]),
    changelog: text('changelog'),
    createdById: uuid('createdById').references(() => platformStaff.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('PlatformEmailTemplateVersion_template_version_unique').on(
      table.templateId,
      table.versionNumber,
    ),
    index('PlatformEmailTemplateVersion_templateId_idx').on(table.templateId),
  ],
);

// scope: primary
export const platformEmailMessages = pgTable(
  'PlatformEmailMessage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    templateId: uuid('templateId').references(() => platformEmailTemplates.id, {
      onDelete: 'set null',
    }),
    toEmail: text('toEmail').notNull(),
    fromEmail: text('fromEmail'),
    subject: text('subject').notNull(),
    status: emailDeliveryStatusEnum('status').notNull().default('QUEUED'),
    providerMessageId: text('providerMessageId'),
    errorMessage: text('errorMessage'),
    sentById: uuid('sentById').references(() => platformStaff.id, { onDelete: 'set null' }),
    sentAt: ts('sentAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('PlatformEmailMessage_templateId_idx').on(table.templateId),
    index('PlatformEmailMessage_status_idx').on(table.status),
    index('PlatformEmailMessage_createdAt_idx').on(table.createdAt),
  ],
);

export type PlatformEmailTemplate = typeof platformEmailTemplates.$inferSelect;
export type NewPlatformEmailTemplate = typeof platformEmailTemplates.$inferInsert;
export type PlatformEmailTemplateVersion = typeof platformEmailTemplateVersions.$inferSelect;
export type NewPlatformEmailTemplateVersion = typeof platformEmailTemplateVersions.$inferInsert;
export type PlatformEmailMessage = typeof platformEmailMessages.$inferSelect;
export type NewPlatformEmailMessage = typeof platformEmailMessages.$inferInsert;
