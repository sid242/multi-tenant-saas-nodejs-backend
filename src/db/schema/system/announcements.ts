import { boolean, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import {
  announcementAudienceEnum,
  announcementSeverityEnum,
  announcementStatusEnum,
} from '../enums';
import { users } from '../identity/users';
import { platformStaff } from '../platform/platform-staff';

// scope: primary
export const announcements = pgTable(
  'Announcement',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    severity: announcementSeverityEnum('severity').notNull().default('INFO'),
    audience: announcementAudienceEnum('audience').notNull().default('ALL'),
    audienceFilter: jsonb('audienceFilter'),
    startsAt: ts('startsAt').notNull().defaultNow(),
    endsAt: ts('endsAt'),
    dismissible: boolean('dismissible').notNull().default(true),
    link: text('link'),
    status: announcementStatusEnum('status').notNull().default('LIVE'),
    createdByStaffId: uuid('createdByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('Announcement_status_startsAt_endsAt_idx').on(table.status, table.startsAt, table.endsAt),
    index('Announcement_audience_idx').on(table.audience),
  ],
);

export type Announcement = typeof announcements.$inferSelect;
export type NewAnnouncement = typeof announcements.$inferInsert;

// scope: primary
export const announcementDismissals = pgTable(
  'AnnouncementDismissal',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    announcementId: uuid('announcementId')
      .notNull()
      .references(() => announcements.id, { onDelete: 'cascade' }),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dismissedAt: ts('dismissedAt').notNull().defaultNow(),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('AnnouncementDismissal_announcement_user_idx').on(
      table.announcementId,
      table.userId,
    ),
    index('AnnouncementDismissal_userId_idx').on(table.userId),
  ],
);

export type AnnouncementDismissal = typeof announcementDismissals.$inferSelect;
export type NewAnnouncementDismissal = typeof announcementDismissals.$inferInsert;

// scope: primary
export const changelogEntries = pgTable(
  'ChangelogEntry',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    version: text('version').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    tags: text('tags').array(),
    publishedAt: ts('publishedAt').notNull().defaultNow(),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('ChangelogEntry_publishedAt_idx').on(table.publishedAt),
    uniqueIndex('ChangelogEntry_version_idx').on(table.version),
  ],
);

export type ChangelogEntry = typeof changelogEntries.$inferSelect;
export type NewChangelogEntry = typeof changelogEntries.$inferInsert;
