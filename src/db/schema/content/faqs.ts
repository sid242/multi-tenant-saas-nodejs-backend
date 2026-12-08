import { boolean, integer, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformStaff } from '../platform/platform-staff';

export const FAQ_STATUSES = ['draft', 'published', 'archived'] as const;
export const FAQ_SURFACES = ['home', 'pricing', 'signup', 'help'] as const;
export const FAQ_LOCALES = ['en', 'hi'] as const;

// scope: primary
export const faqGroups = pgTable('FaqGroup', {
  id: uuid('id').defaultRandom().primaryKey(),
  key: text('key').notNull().unique(),
  displayOrder: integer('displayOrder').notNull().default(0),
  isActive: boolean('isActive').notNull().default(true),
});

// scope: primary
export const faqs = pgTable('Faq', {
  id: uuid('id').defaultRandom().primaryKey(),
  groupId: uuid('groupId').references(() => faqGroups.id, { onDelete: 'restrict' }),
  status: text('status', { enum: FAQ_STATUSES }).notNull().default('draft'),
  displayOrder: integer('displayOrder').notNull().default(0),
  version: integer('version').notNull().default(1),
  publishedAt: ts('publishedAt'),
  createdByStaffId: uuid('createdByStaffId').references(() => platformStaff.id, {
    onDelete: 'set null',
  }),
  updatedByStaffId: uuid('updatedByStaffId').references(() => platformStaff.id, {
    onDelete: 'set null',
  }),
  createdAt: ts('createdAt').notNull().defaultNow(),
  updatedAt: ts('updatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// scope: primary
export const faqPlacements = pgTable(
  'FaqPlacement',
  {
    faqId: uuid('faqId')
      .notNull()
      .references(() => faqs.id, { onDelete: 'cascade' }),
    surface: text('surface', { enum: FAQ_SURFACES }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.faqId, table.surface] })],
);

// scope: primary
export const faqTranslations = pgTable(
  'FaqTranslation',
  {
    faqId: uuid('faqId')
      .notNull()
      .references(() => faqs.id, { onDelete: 'cascade' }),
    locale: text('locale', { enum: FAQ_LOCALES }).notNull(),
    question: text('question').notNull(),
    answer: text('answer').notNull(),
  },
  (table) => [primaryKey({ columns: [table.faqId, table.locale] })],
);
