import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { membershipStatusEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenants } from './tenants';

// scope: tenant
export const tenantMembers = pgTable(
  'TenantMember',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: membershipStatusEnum('status').notNull().default('ACTIVE'),

    // SCIM 2.0 & Identity synchronization
    externalId: text('externalId'),
    tokenVersion: integer('tokenVersion').notNull().default(1),
    statusChangedAt: ts('statusChangedAt'),
    ssoBypass: boolean('ssoBypass').notNull().default(false),

    // Tenant-specific member metadata (isolated from global identity)
    memberCode: text('memberCode'),
    phone: text('phone'),
    jobTitle: text('jobTitle'),
    department: text('department'),
    departmentId: text('departmentId'),
    primaryDepartmentId: uuid('primaryDepartmentId'),
    shiftId: uuid('shiftId'),
    managerMemberId: uuid('managerMemberId'),
    location: text('location'),
    regionId: text('regionId'),
    employmentType: text('employmentType'),
    startDate: ts('startDate'),
    endDate: ts('endDate'),
    workEmail: text('workEmail'),
    displayName: text('displayName'),
    avatarUrl: text('avatarUrl'),

    // Offboarding lifecycle
    offboardedAt: ts('offboardedAt'),
    offboardedByMemberId: uuid('offboardedByMemberId'),
    reassignedToMemberId: uuid('reassignedToMemberId'),

    invitedAt: ts('invitedAt'),
    joinedAt: ts('joinedAt').notNull().defaultNow(),
    lastLoginAt: ts('lastLoginAt'),
    deletedAt: ts('deletedAt'),

    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('TenantMember_tenantId_id_unique').on(table.tenantId, table.id),
    uniqueIndex('TenantMember_tenantId_userId_unique').on(table.tenantId, table.userId),
    index('TenantMember_userId_status_idx').on(table.userId, table.status),
    index('TenantMember_tenantId_status_idx').on(table.tenantId, table.status),
    index('TenantMember_tenantId_status_createdAt_idx').on(
      table.tenantId,
      table.status,
      table.createdAt,
    ),
    index('TenantMember_tenantId_externalId_idx').on(table.tenantId, table.externalId),
    index('TenantMember_memberCode_idx').on(table.memberCode),
    index('TenantMember_department_idx').on(table.department),
    index('TenantMember_departmentId_idx').on(table.departmentId),
    index('TenantMember_primaryDepartmentId_idx').on(table.tenantId, table.primaryDepartmentId),
    index('TenantMember_shiftId_idx').on(table.tenantId, table.shiftId),
    index('TenantMember_managerMemberId_idx').on(table.tenantId, table.managerMemberId),
    index('TenantMember_regionId_idx').on(table.regionId),
    index('TenantMember_deletedAt_idx').on(table.deletedAt),
    foreignKey({
      name: 'TenantMember_tenantId_primaryDepartmentId_fk',
      columns: [table.tenantId, table.primaryDepartmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'TenantMember_tenantId_shiftId_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'TenantMember_tenantId_managerMemberId_fk',
      columns: [table.tenantId, table.managerMemberId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'TenantMember_tenantId_offboardedByMemberId_fk',
      columns: [table.tenantId, table.offboardedByMemberId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'TenantMember_tenantId_reassignedToMemberId_fk',
      columns: [table.tenantId, table.reassignedToMemberId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('set null'),
    check(
      'TenantMember_employmentType_check',
      sql`${table.employmentType} IS NULL OR ${table.employmentType} IN ('FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'INTERN')`,
    ),
  ],
);

export type TenantMember = typeof tenantMembers.$inferSelect;
export type NewTenantMember = typeof tenantMembers.$inferInsert;

export const publicTenantMember = {
  id: tenantMembers.id,
  tenantId: tenantMembers.tenantId,
  userId: tenantMembers.userId,
  status: tenantMembers.status,
  memberCode: tenantMembers.memberCode,
  phone: tenantMembers.phone,
  jobTitle: tenantMembers.jobTitle,
  department: tenantMembers.department,
  departmentId: tenantMembers.departmentId,
  primaryDepartmentId: tenantMembers.primaryDepartmentId,
  shiftId: tenantMembers.shiftId,
  managerMemberId: tenantMembers.managerMemberId,
  location: tenantMembers.location,
  regionId: tenantMembers.regionId,
  employmentType: tenantMembers.employmentType,
  startDate: tenantMembers.startDate,
  endDate: tenantMembers.endDate,
  workEmail: tenantMembers.workEmail,
  avatarUrl: tenantMembers.avatarUrl,
  offboardedAt: tenantMembers.offboardedAt,
  offboardedByMemberId: tenantMembers.offboardedByMemberId,
  reassignedToMemberId: tenantMembers.reassignedToMemberId,
  invitedAt: tenantMembers.invitedAt,
  joinedAt: tenantMembers.joinedAt,
  lastLoginAt: tenantMembers.lastLoginAt,
  createdAt: tenantMembers.createdAt,
};
