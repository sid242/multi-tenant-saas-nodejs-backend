import { isNotNull, isNull } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { userGroups } from '../identity/user-groups';
import { users } from '../identity/users';
import { platformRoles } from '../platform/platform-roles';
import { platformStaff } from '../platform/platform-staff';
import { tenantMembers, tenants } from '../tenancy/index';
import { roles } from './rbac';

export const policyEffectEnum = pgEnum('policy_effect', ['allow', 'deny']);

// scope: primary
export const policies = pgTable(
  'Policy',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }), // null for platform-scoped policies
    name: text('name').notNull(),
    description: text('description'),
    resource: text('resource').notNull(), // e.g., 'leads'
    action: text('action').notNull(), // e.g., 'read', 'update', 'delete', 'export', '*'
    effect: policyEffectEnum('effect').notNull().default('allow'),
    conditions: jsonb('conditions').notNull(), // validated JSON condition tree
    isActive: boolean('isActive').notNull().default(true),
    priority: integer('priority').notNull().default(0),
    createdBy: uuid('createdBy').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updatedBy').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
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
    index('Policy_tenantId_resource_action_idx').on(table.tenantId, table.resource, table.action),
    index('Policy_tenantId_isActive_idx').on(table.tenantId, table.isActive),
    uniqueIndex('Policy_tenant_name_unique')
      .on(table.tenantId, table.name)
      .where(isNotNull(table.tenantId)),
    uniqueIndex('Policy_platform_name_unique').on(table.name).where(isNull(table.tenantId)),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'Policy_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'Policy_tenantId_updatedByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type Policy = typeof policies.$inferSelect;
export type NewPolicy = typeof policies.$inferInsert;
export type PolicyEffect = (typeof policyEffectEnum.enumValues)[number];

// scope: primary
export const rolePolicies = pgTable(
  'RolePolicy',
  {
    roleId: uuid('roleId')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    policyId: uuid('policyId')
      .notNull()
      .references(() => policies.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.policyId] }),
    index('RolePolicy_roleId_idx').on(table.roleId),
    index('RolePolicy_policyId_idx').on(table.policyId),
    index('RolePolicy_tenantId_idx').on(table.tenantId),
  ],
);

export type RolePolicy = typeof rolePolicies.$inferSelect;
export type NewRolePolicy = typeof rolePolicies.$inferInsert;

// scope: primary
export const platformRolePolicies = pgTable(
  'PlatformRolePolicy',
  {
    roleId: uuid('roleId')
      .notNull()
      .references(() => platformRoles.id, { onDelete: 'cascade' }),
    policyId: uuid('policyId')
      .notNull()
      .references(() => policies.id, { onDelete: 'cascade' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.policyId] }),
    index('PlatformRolePolicy_roleId_idx').on(table.roleId),
    index('PlatformRolePolicy_policyId_idx').on(table.policyId),
  ],
);

export type PlatformRolePolicy = typeof platformRolePolicies.$inferSelect;
export type NewPlatformRolePolicy = typeof platformRolePolicies.$inferInsert;

// scope: primary
export const userGroupPlatformRoles = pgTable(
  'UserGroupPlatformRole',
  {
    groupId: uuid('groupId')
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    roleId: uuid('roleId')
      .notNull()
      .references(() => platformRoles.id, { onDelete: 'cascade' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.roleId] }),
    index('UserGroupPlatformRole_groupId_idx').on(table.groupId),
    index('UserGroupPlatformRole_roleId_idx').on(table.roleId),
  ],
);

export type UserGroupPlatformRole = typeof userGroupPlatformRoles.$inferSelect;
export type NewUserGroupPlatformRole = typeof userGroupPlatformRoles.$inferInsert;

// scope: primary
export const groupPolicies = pgTable(
  'GroupPolicy',
  {
    groupId: uuid('groupId')
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    policyId: uuid('policyId')
      .notNull()
      .references(() => policies.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.policyId] }),
    index('GroupPolicy_groupId_idx').on(table.groupId),
    index('GroupPolicy_policyId_idx').on(table.policyId),
    index('GroupPolicy_tenantId_idx').on(table.tenantId),
  ],
);

export type GroupPolicy = typeof groupPolicies.$inferSelect;
export type NewGroupPolicy = typeof groupPolicies.$inferInsert;
