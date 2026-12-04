import { isNotNull, sql } from 'drizzle-orm';
import { foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { userGroupScopeEnum, userGroupStatusEnum } from '../enums';
import { departments, shifts } from '../org/structures';
import { platformStaff } from '../platform/platform-staff';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';
import { users } from './users';

// scope: tenant
export const userGroups = pgTable(
  'UserGroup',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    scope: userGroupScopeEnum('scope').notNull().default('TENANT'),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    status: userGroupStatusEnum('status').notNull().default('ACTIVE'),
    createdBy: uuid('createdBy'),
    updatedBy: uuid('updatedBy'),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    createdByStaffId: uuid('createdByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    updatedByStaffId: uuid('updatedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    archivedAt: ts('archivedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('UserGroup_platform_slug_unique')
      .on(table.slug)
      .where(sql`"scope" = 'PLATFORM' AND "archivedAt" IS NULL`),
    uniqueIndex('UserGroup_tenant_slug_unique')
      .on(table.tenantId, table.slug)
      .where(sql`"scope" = 'TENANT' AND "archivedAt" IS NULL`),
    index('UserGroup_scope_status_idx').on(table.scope, table.status),
    index('UserGroup_tenantId_status_idx').on(table.tenantId, table.status),
    index('UserGroup_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('UserGroup_scope_createdAt_idx').on(table.scope, table.createdAt),
    index('UserGroup_tenantId_departmentId_idx').on(table.tenantId, table.departmentId),
    index('UserGroup_tenantId_shiftId_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'UserGroup_tenantId_createdByMemberId_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'UserGroup_tenantId_updatedByMemberId_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'UserGroup_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'UserGroup_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
  ],
);

export type UserGroup = typeof userGroups.$inferSelect;
export type NewUserGroup = typeof userGroups.$inferInsert;

// scope: tenant
export const userGroupMembers = pgTable(
  'UserGroupMember',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('groupId')
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }),
    staffId: uuid('staffId').references(() => platformStaff.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    addedByMemberId: uuid('addedByMemberId'),
    addedByStaffId: uuid('addedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    addedBy: uuid('addedBy'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('UserGroupMember_tenant_addedByMemberId_idx').on(table.tenantId, table.addedByMemberId),
    foreignKey({
      name: 'UserGroupMember_tenant_actor_fk',
      columns: [table.tenantId, table.addedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    uniqueIndex('UserGroupMember_group_user_unique')
      .on(table.groupId, table.userId)
      .where(isNotNull(table.userId)),
    uniqueIndex('UserGroupMember_group_staff_unique')
      .on(table.groupId, table.staffId)
      .where(isNotNull(table.staffId)),
    index('UserGroupMember_groupId_idx').on(table.groupId),
    index('UserGroupMember_userId_idx').on(table.userId),
    index('UserGroupMember_staffId_idx').on(table.staffId),
    index('UserGroupMember_tenantId_idx').on(table.tenantId),
  ],
);

export type UserGroupMember = typeof userGroupMembers.$inferSelect;
export type NewUserGroupMember = typeof userGroupMembers.$inferInsert;
