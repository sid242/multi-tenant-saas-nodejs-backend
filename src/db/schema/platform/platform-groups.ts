import { boolean, index, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformRoles } from './platform-roles';
import { platformStaff } from './platform-staff';

// scope: primary
export const platformUserGroups = pgTable(
  'PlatformUserGroup',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    isActive: boolean('isActive').notNull().default(true),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex('PlatformUserGroup_key_idx').on(table.key)],
);

// scope: primary
export const platformUserGroupMembers = pgTable(
  'PlatformUserGroupMember',
  {
    groupId: uuid('groupId')
      .notNull()
      .references(() => platformUserGroups.id, { onDelete: 'cascade' }),
    staffId: uuid('staffId')
      .notNull()
      .references(() => platformStaff.id, { onDelete: 'cascade' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.staffId] }),
    index('PlatformUserGroupMember_groupId_idx').on(table.groupId),
    index('PlatformUserGroupMember_staffId_idx').on(table.staffId),
  ],
);

// scope: primary
export const platformUserGroupRoles = pgTable(
  'PlatformUserGroupRole',
  {
    groupId: uuid('groupId')
      .notNull()
      .references(() => platformUserGroups.id, { onDelete: 'cascade' }),
    roleId: uuid('roleId')
      .notNull()
      .references(() => platformRoles.id, { onDelete: 'cascade' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.roleId] }),
    index('PlatformUserGroupRole_groupId_idx').on(table.groupId),
    index('PlatformUserGroupRole_roleId_idx').on(table.roleId),
  ],
);
