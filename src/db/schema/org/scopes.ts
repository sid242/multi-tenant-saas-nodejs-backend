import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import { memberScopeDimensionEnum } from '../enums';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';
import { departments, shifts } from './structures';

// scope: tenant
export const memberDataScopes = pgTable(
  'MemberDataScope',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('memberId').notNull(),
    dimension: memberScopeDimensionEnum('dimension').notNull(),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    geoLevel: smallint('geoLevel'),
    geoEntityId: bigint('geoEntityId', { mode: 'number' }), // soft ref to primary geo.geo_entities
    includeChildren: boolean('includeChildren').notNull().default(true),
    grantedByMemberId: uuid('grantedByMemberId'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('MemberDataScope_tenantId_memberId_dimension_idx').on(
      table.tenantId,
      table.memberId,
      table.dimension,
    ),
    uniqueIndex('MemberDataScope_member_dept_unique')
      .on(table.tenantId, table.memberId, table.departmentId)
      .where(sql`${table.dimension} = 'DEPARTMENT'`),
    uniqueIndex('MemberDataScope_member_shift_unique')
      .on(table.tenantId, table.memberId, table.shiftId)
      .where(sql`${table.dimension} = 'SHIFT'`),
    uniqueIndex('MemberDataScope_member_geo_unique')
      .on(table.tenantId, table.memberId, table.geoLevel, table.geoEntityId)
      .where(sql`${table.dimension} = 'GEO'`),
    foreignKey({
      columns: [table.tenantId, table.memberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'MemberDataScope_tenantId_memberId_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
      name: 'MemberDataScope_tenantId_departmentId_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
      name: 'MemberDataScope_tenantId_shiftId_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenantId, table.grantedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'MemberDataScope_tenantId_grantedByMemberId_fk',
    }).onDelete('set null'),
    check(
      'MemberDataScope_dimension_columns_check',
      sql`(
        (${table.dimension} = 'DEPARTMENT' AND ${table.departmentId} IS NOT NULL AND ${table.shiftId} IS NULL AND ${table.geoLevel} IS NULL AND ${table.geoEntityId} IS NULL)
        OR (${table.dimension} = 'SHIFT' AND ${table.shiftId} IS NOT NULL AND ${table.departmentId} IS NULL AND ${table.geoLevel} IS NULL AND ${table.geoEntityId} IS NULL)
        OR (${table.dimension} = 'GEO' AND ${table.geoLevel} IS NOT NULL AND ${table.geoEntityId} IS NOT NULL AND ${table.departmentId} IS NULL AND ${table.shiftId} IS NULL)
      )`,
    ),
  ],
);

// scope: tenant
export const tenantGeoAccess = pgTable(
  'TenantGeoAccess',
  {
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    geoLevel: smallint('geoLevel').notNull(),
    geoEntityId: bigint('geoEntityId', { mode: 'number' }).notNull(), // soft ref to primary geo.geo_entities
    includeChildren: boolean('includeChildren').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.geoLevel, table.geoEntityId] })],
);

// scope: tenant
export const memberHierarchy = pgTable(
  'MemberHierarchy',
  {
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    ancestorId: uuid('ancestorId').notNull(),
    descendantId: uuid('descendantId').notNull(),
    depth: integer('depth').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.ancestorId, table.descendantId] }),
    index('MemberHierarchy_tenantId_descendantId_idx').on(table.tenantId, table.descendantId),
    index('MemberHierarchy_tenantId_ancestorId_depth_idx').on(
      table.tenantId,
      table.ancestorId,
      table.depth,
    ),
    foreignKey({
      columns: [table.tenantId, table.ancestorId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'MemberHierarchy_tenantId_ancestorId_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenantId, table.descendantId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'MemberHierarchy_tenantId_descendantId_fk',
    }).onDelete('cascade'),
    check('MemberHierarchy_depth_nonnegative_check', sql`${table.depth} >= 0`),
  ],
);

// scope: tenant
export const entityAssignments = pgTable(
  'EntityAssignment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entityType: text('entityType').notNull(),
    entityId: uuid('entityId').notNull(),
    assigneeMemberId: uuid('assigneeMemberId').notNull(),
    assignedByMemberId: uuid('assignedByMemberId'),
    assignedAt: ts('assignedAt').notNull().defaultNow(),
    unassignedAt: ts('unassignedAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('EntityAssignment_active_unique')
      .on(table.tenantId, table.entityType, table.entityId, table.assigneeMemberId)
      .where(sql`${table.unassignedAt} IS NULL`),
    index('EntityAssignment_tenantId_assignee_entityType_idx').on(
      table.tenantId,
      table.assigneeMemberId,
      table.entityType,
    ),
    index('EntityAssignment_tenantId_entityType_entityId_idx').on(
      table.tenantId,
      table.entityType,
      table.entityId,
    ),
    foreignKey({
      columns: [table.tenantId, table.assigneeMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'EntityAssignment_tenantId_assigneeMemberId_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenantId, table.assignedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'EntityAssignment_tenantId_assignedByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type MemberDataScope = typeof memberDataScopes.$inferSelect;
export type NewMemberDataScope = typeof memberDataScopes.$inferInsert;
export type TenantGeoAccess = typeof tenantGeoAccess.$inferSelect;
export type NewTenantGeoAccess = typeof tenantGeoAccess.$inferInsert;
export type MemberHierarchyRow = typeof memberHierarchy.$inferSelect;
export type EntityAssignment = typeof entityAssignments.$inferSelect;
export type NewEntityAssignment = typeof entityAssignments.$inferInsert;
