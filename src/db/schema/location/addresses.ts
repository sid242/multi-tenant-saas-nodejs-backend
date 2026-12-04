import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { addressOwnerTypeEnum, addressTypeEnum, localityKindEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';

// scope: tenant
export const addresses = pgTable(
  'Address',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerType: addressOwnerTypeEnum('ownerType').notNull(),
    ownerId: uuid('ownerId').notNull(), // User.id | Tenant.id | TenantMember.id
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }), // null = personal USER address
    userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }),
    memberId: uuid('memberId'),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),

    type: addressTypeEnum('type').notNull().default('OTHER'),
    label: text('label'),
    isDefault: boolean('isDefault').notNull().default(false),
    recipientName: text('recipientName'),
    phone: text('phone'),

    line1: text('line1').notNull(),
    line2: text('line2'),
    landmark: text('landmark'),
    postalCode: text('postalCode'),
    countryCode: text('countryCode').notNull().default('IN'),

    // Soft references to geo.geo_entities: NO foreign keys (dedicated tenant DBs have no geo schema)
    stateGeoId: bigint('stateGeoId', { mode: 'number' }),
    districtGeoId: bigint('districtGeoId', { mode: 'number' }),
    subdistrictGeoId: bigint('subdistrictGeoId', { mode: 'number' }),
    localityGeoId: bigint('localityGeoId', { mode: 'number' }),
    localityKind: localityKindEnum('localityKind'), // 'CITY' | 'VILLAGE'
    areaGeoId: bigint('areaGeoId', { mode: 'number' }),

    // Name snapshots (survive geo refreshes; hold free text for non-India addresses)
    stateName: text('stateName'),
    districtName: text('districtName'),
    subdistrictName: text('subdistrictName'),
    localityName: text('localityName'),
    areaName: text('areaName'),

    latitude: numeric('latitude', { precision: 9, scale: 6 }),
    longitude: numeric('longitude', { precision: 9, scale: 6 }),

    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: ts('deletedAt'),
  },
  (t) => [
    index('Address_owner_idx').on(t.ownerType, t.ownerId),
    index('Address_tenantId_idx').on(t.tenantId),
    index('Address_tenantId_memberId_idx').on(t.tenantId, t.memberId),
    index('Address_tenantId_departmentId_idx').on(t.tenantId, t.departmentId),
    index('Address_tenantId_shiftId_idx').on(t.tenantId, t.shiftId),
    foreignKey({
      name: 'Address_tenant_creator_fk',
      columns: [t.tenantId, t.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'Address_tenant_updater_fk',
      columns: [t.tenantId, t.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'Address_tenant_department_fk',
      columns: [t.tenantId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'Address_tenant_shift_fk',
      columns: [t.tenantId, t.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.tenantId, t.memberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'Address_tenantId_memberId_fk',
    }).onDelete('cascade'),
    uniqueIndex('Address_default_unique')
      .on(t.ownerType, t.ownerId, t.type)
      .where(sql`${t.isDefault} = true AND ${t.deletedAt} IS NULL`),
  ],
);

export type Address = typeof addresses.$inferSelect;
export type NewAddress = typeof addresses.$inferInsert;
