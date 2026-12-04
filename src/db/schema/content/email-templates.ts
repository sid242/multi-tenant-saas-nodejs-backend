import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import {
  emailDeliveryStatusEnum,
  emailSuppressionReasonEnum,
  emailTemplateCategoryEnum,
  emailTemplateStatusEnum,
} from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';

// scope: tenant
export const emailTemplates = pgTable(
  'EmailTemplate',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    subject: text('subject').notNull(),
    category: emailTemplateCategoryEnum('category').notNull().default('CUSTOM'),
    status: emailTemplateStatusEnum('status').notNull().default('DRAFT'),
    locale: text('locale').notNull().default('en'),
    currentVersion: integer('currentVersion').notNull().default(1),
    isSystemOverride: boolean('isSystemOverride').notNull().default(false),
    lastPublishedAt: ts('lastPublishedAt'),
    description: text('description'),
    senderName: text('senderName'),
    fromEmail: text('fromEmail'),
    replyTo: text('replyTo'),
    htmlContent: text('htmlContent').notNull(),
    designJson: jsonb('designJson'),
    variables: jsonb('variables').$type<string[]>().notNull().default([]),
    createdById: uuid('createdById').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('EmailTemplate_tenant_id_unique').on(table.tenantId, table.id),
    index('EmailTemplate_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('EmailTemplate_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'EmailTemplate_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'EmailTemplate_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'EmailTemplate_tenant_updater_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    uniqueIndex('EmailTemplate_tenantId_slug_locale_unique').on(
      table.tenantId,
      table.slug,
      table.locale,
    ),
    index('EmailTemplate_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('EmailTemplate_tenantId_status_createdAt_idx').on(
      table.tenantId,
      table.status,
      table.createdAt,
    ),
    index('EmailTemplate_tenantId_category_createdAt_idx').on(
      table.tenantId,
      table.category,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'EmailTemplate_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type NewEmailTemplate = typeof emailTemplates.$inferInsert;

// scope: tenant
export const emailTemplateVersions = pgTable(
  'EmailTemplateVersion',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    templateId: uuid('templateId')
      .notNull()
      .references(() => emailTemplates.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    subject: text('subject').notNull(),
    htmlContent: text('htmlContent').notNull(),
    designJson: jsonb('designJson'),
    variables: jsonb('variables').$type<string[]>().notNull().default([]),
    createdById: uuid('createdById').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('EmailTemplateVersion_tenantId_templateId_version_unique').on(
      table.tenantId,
      table.templateId,
      table.version,
    ),
    index('EmailTemplateVersion_tenantId_templateId_createdAt_idx').on(
      table.tenantId,
      table.templateId,
      table.createdAt,
    ),
    foreignKey({
      name: 'EmailTemplateVersion_tenant_template_fk',
      columns: [table.tenantId, table.templateId],
      foreignColumns: [emailTemplates.tenantId, emailTemplates.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'EmailTemplateVersion_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type EmailTemplateVersion = typeof emailTemplateVersions.$inferSelect;
export type NewEmailTemplateVersion = typeof emailTemplateVersions.$inferInsert;

// scope: tenant
export const emailMessages = pgTable(
  'EmailMessage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    templateId: uuid('templateId').references(() => emailTemplates.id, { onDelete: 'set null' }),
    templateSlug: text('templateSlug'),
    createdByMemberId: uuid('createdByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    to: text('to').notNull(),
    subject: text('subject').notNull(),
    status: emailDeliveryStatusEnum('status').notNull().default('QUEUED'),
    provider: text('provider'),
    providerMessageId: text('providerMessageId'),
    attempts: integer('attempts').notNull().default(1),
    lastError: text('lastError'),
    sentAt: ts('sentAt'),
    deliveredAt: ts('deliveredAt'),
    openedAt: ts('openedAt'),
    relatedEntityType: text('relatedEntityType'),
    relatedEntityId: text('relatedEntityId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: 'EmailMessage_tenant_template_fk',
      columns: [table.tenantId, table.templateId],
      foreignColumns: [emailTemplates.tenantId, emailTemplates.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'EmailMessage_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'EmailMessage_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'EmailMessage_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('EmailMessage_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('EmailMessage_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('EmailMessage_tenant_shift_idx').on(table.tenantId, table.shiftId),
    index('EmailMessage_tenantId_status_createdAt_idx').on(
      table.tenantId,
      table.status,
      table.createdAt,
    ),
    index('EmailMessage_tenantId_to_idx').on(table.tenantId, table.to),
    index('EmailMessage_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('EmailMessage_templateId_idx').on(table.templateId),
  ],
);

export type EmailMessage = typeof emailMessages.$inferSelect;
export type NewEmailMessage = typeof emailMessages.$inferInsert;

// scope: tenant
export const emailSuppressions = pgTable(
  'EmailSuppression',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    reason: emailSuppressionReasonEnum('reason').notNull().default('BOUNCE'),
    details: text('details'),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: 'EmailSuppression_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'EmailSuppression_tenant_updater_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'EmailSuppression_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'EmailSuppression_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('EmailSuppression_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('EmailSuppression_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('EmailSuppression_tenant_shift_idx').on(table.tenantId, table.shiftId),
    uniqueIndex('EmailSuppression_tenantId_email_unique').on(table.tenantId, table.email),
    index('EmailSuppression_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
  ],
);

export type EmailSuppression = typeof emailSuppressions.$inferSelect;
export type NewEmailSuppression = typeof emailSuppressions.$inferInsert;
