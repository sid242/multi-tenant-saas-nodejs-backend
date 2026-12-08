import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformStaff } from '../platform/platform-staff';

// Platform-owned content is always stored in the primary database.
// scope: primary
export const blogAuthors = pgTable('BlogAuthor', {
  id: uuid('id').defaultRandom().primaryKey(),
  staffId: uuid('staffId').references(() => platformStaff.id, { onDelete: 'set null' }),
  displayName: text('displayName').notNull(),
  slug: text('slug').notNull().unique(),
  bio: text('bio'),
  avatarUrl: text('avatarUrl'),
  avatarMediaId: uuid('avatarMediaId').references(() => blogMedia.id, { onDelete: 'set null' }),
  jobTitle: text('jobTitle'),
  links: jsonb('links').$type<{ website?: string; linkedin?: string; x?: string }>(),
  isActive: boolean('isActive').notNull().default(true),
  createdAt: ts('createdAt').notNull().defaultNow(),
  updatedAt: ts('updatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// scope: primary
export const blogAuthorSlugs = pgTable(
  'BlogAuthorSlug',
  {
    slug: text('slug').primaryKey(),
    authorId: uuid('authorId')
      .notNull()
      .references(() => blogAuthors.id, { onDelete: 'restrict' }),
    isCurrent: boolean('isCurrent').notNull().default(true),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('BlogAuthorSlug_current_idx')
      .on(table.authorId)
      .where(sql`${table.isCurrent}`),
  ],
);

// scope: primary
export const blogCategories = pgTable('BlogCategory', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  displayOrder: integer('displayOrder').notNull().default(0),
  isActive: boolean('isActive').notNull().default(true),
  seoTitle: text('seoTitle'),
  metaDescription: text('metaDescription'),
  createdAt: ts('createdAt').notNull().defaultNow(),
  updatedAt: ts('updatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// scope: primary
export const blogTags = pgTable('BlogTag', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  normalizedName: text('normalizedName').notNull().unique(),
  description: text('description'),
  isActive: boolean('isActive').notNull().default(true),
  createdAt: ts('createdAt').notNull().defaultNow(),
  updatedAt: ts('updatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// scope: primary
export const blogPosts = pgTable(
  'BlogPost',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    excerpt: text('excerpt'),
    body: jsonb('body').notNull(),
    coverUrl: text('coverUrl'),
    coverAlt: text('coverAlt'),
    authorId: uuid('authorId').references(() => blogAuthors.id, { onDelete: 'restrict' }),
    primaryCategoryId: uuid('primaryCategoryId').references(() => blogCategories.id, {
      onDelete: 'restrict',
    }),
    status: text('status').notNull().default('draft'),
    featured: boolean('featured').notNull().default(false),
    readingMinutes: integer('readingMinutes').notNull().default(1),
    publishedAt: ts('publishedAt'),
    scheduledAt: ts('scheduledAt'),
    archivedAt: ts('archivedAt'),
    deletedAt: ts('deletedAt'),
    seoTitle: text('seoTitle'),
    metaDescription: text('metaDescription'),
    ogTitle: text('ogTitle'),
    ogDescription: text('ogDescription'),
    robotsIndex: boolean('robotsIndex').notNull().default(true),
    robotsFollow: boolean('robotsFollow').notNull().default(true),
    version: integer('version').notNull().default(1),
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
  },
  (table) => [
    check(
      'BlogPost_status_check',
      sql`${table.status} in ('draft', 'in_review', 'scheduled', 'published', 'archived')`,
    ),
    check(
      'BlogPost_published_at_check',
      sql`${table.status} <> 'published' or ${table.publishedAt} is not null`,
    ),
    check(
      'BlogPost_scheduled_at_check',
      sql`${table.status} <> 'scheduled' or ${table.scheduledAt} is not null`,
    ),
    index('BlogPost_public_idx').on(table.status, table.publishedAt),
    index('BlogPost_updated_idx').on(table.updatedAt),
    index('BlogPost_author_idx').on(table.authorId),
    index('BlogPost_category_idx').on(table.primaryCategoryId),
  ],
);

// Current and historical slugs share one unique namespace per resource type. A
// partial unique index permits only one canonical slug for a resource.
// scope: primary
export const blogPostSlugs = pgTable(
  'BlogPostSlug',
  {
    slug: text('slug').primaryKey(),
    postId: uuid('postId')
      .notNull()
      .references(() => blogPosts.id, { onDelete: 'restrict' }),
    isCurrent: boolean('isCurrent').notNull().default(true),
    createdAt: ts('createdAt').notNull().defaultNow(),
    createdByStaffId: uuid('createdByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('BlogPostSlug_current_idx')
      .on(table.postId)
      .where(sql`${table.isCurrent}`),
    index('BlogPostSlug_post_idx').on(table.postId),
  ],
);

// scope: primary
export const blogCategorySlugs = pgTable(
  'BlogCategorySlug',
  {
    slug: text('slug').primaryKey(),
    categoryId: uuid('categoryId')
      .notNull()
      .references(() => blogCategories.id, { onDelete: 'restrict' }),
    isCurrent: boolean('isCurrent').notNull().default(true),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('BlogCategorySlug_current_idx')
      .on(table.categoryId)
      .where(sql`${table.isCurrent}`),
  ],
);

// scope: primary
export const blogTagSlugs = pgTable(
  'BlogTagSlug',
  {
    slug: text('slug').primaryKey(),
    tagId: uuid('tagId')
      .notNull()
      .references(() => blogTags.id, { onDelete: 'restrict' }),
    isCurrent: boolean('isCurrent').notNull().default(true),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('BlogTagSlug_current_idx')
      .on(table.tagId)
      .where(sql`${table.isCurrent}`),
  ],
);

// scope: primary
export const blogPostCategories = pgTable(
  'BlogPostCategory',
  {
    postId: uuid('postId')
      .notNull()
      .references(() => blogPosts.id, { onDelete: 'cascade' }),
    categoryId: uuid('categoryId')
      .notNull()
      .references(() => blogCategories.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.categoryId] }),
    index('BlogPostCategory_category_idx').on(table.categoryId),
  ],
);

// scope: primary
export const blogPostTags = pgTable(
  'BlogPostTag',
  {
    postId: uuid('postId')
      .notNull()
      .references(() => blogPosts.id, { onDelete: 'cascade' }),
    tagId: uuid('tagId')
      .notNull()
      .references(() => blogTags.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.tagId] }),
    index('BlogPostTag_tag_idx').on(table.tagId),
  ],
);

// scope: primary
export const blogMedia = pgTable('BlogMedia', {
  id: uuid('id').defaultRandom().primaryKey(),
  key: text('key').notNull().unique(),
  filename: text('filename').notNull(),
  contentType: text('contentType').notNull(),
  size: integer('size').notNull(),
  width: integer('width'),
  height: integer('height'),
  alt: text('alt').notNull().default(''),
  confirmedAt: ts('confirmedAt'),
  createdByStaffId: uuid('createdByStaffId').references(() => platformStaff.id, {
    onDelete: 'set null',
  }),
  createdAt: ts('createdAt').notNull().defaultNow(),
});

// scope: primary
export const blogPostMedia = pgTable(
  'BlogPostMedia',
  {
    postId: uuid('postId')
      .notNull()
      .references(() => blogPosts.id, { onDelete: 'cascade' }),
    mediaId: uuid('mediaId')
      .notNull()
      .references(() => blogMedia.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.mediaId] }),
    index('BlogPostMedia_media_idx').on(table.mediaId),
  ],
);
