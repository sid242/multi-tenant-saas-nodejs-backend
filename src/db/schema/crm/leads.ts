import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';

export const leadStatusEnum = pgEnum('lead_status', [
  'new',
  'contacted',
  'qualified',
  'proposal',
  'won',
  'lost',
]);

// scope: tenant
export const leads = pgTable(
  'Lead',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    company: text('company'),
    status: leadStatusEnum('status').notNull().default('new'),
    value: integer('value').notNull().default(0), // minor units / currency cents
    departmentId: text('departmentId'), // e.g. 'sales-north', 'enterprise'
    regionId: text('regionId'), // e.g. 'apac', 'emea', 'amer'
    departmentScopeId: uuid('departmentScopeId'), // structured scope; preserve legacy departmentId text until contract release
    shiftId: uuid('shiftId'),
    countryGeoId: bigint('countryGeoId', { mode: 'number' }),
    stateGeoId: bigint('stateGeoId', { mode: 'number' }),
    districtGeoId: bigint('districtGeoId', { mode: 'number' }),
    localityGeoId: bigint('localityGeoId', { mode: 'number' }),
    currency: text('currency'),
    version: integer('version').default(1),
    assignedMemberId: uuid('assignedMemberId').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    isConfidential: boolean('isConfidential').notNull().default(false),
    notes: text('notes'),
    createdBy: uuid('createdBy').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updatedBy').references(() => users.id, { onDelete: 'set null' }),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('Lead_tenantId_status_idx').on(table.tenantId, table.status),
    index('Lead_tenantId_assignedMemberId_idx').on(table.tenantId, table.assignedMemberId),
    index('Lead_tenantId_departmentId_idx').on(table.tenantId, table.departmentId),
    index('Lead_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('Lead_tenantId_departmentScopeId_idx').on(table.tenantId, table.departmentScopeId),
    index('Lead_tenantId_shiftId_idx').on(table.tenantId, table.shiftId),
    index('Lead_tenantId_countryGeoId_idx').on(table.tenantId, table.countryGeoId),
    index('Lead_tenantId_stateGeoId_idx').on(table.tenantId, table.stateGeoId),
    index('Lead_tenantId_districtGeoId_idx').on(table.tenantId, table.districtGeoId),
    index('Lead_tenantId_localityGeoId_idx').on(table.tenantId, table.localityGeoId),
    foreignKey({
      name: 'Lead_tenant_department_fk',
      columns: [table.tenantId, table.departmentScopeId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'Lead_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'Lead_tenant_assignee_fk',
      columns: [table.tenantId, table.assignedMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'Lead_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'Lead_tenantId_updatedByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;
export type LeadStatus = (typeof leadStatusEnum.enumValues)[number];
