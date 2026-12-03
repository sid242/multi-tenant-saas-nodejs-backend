import { sql } from 'drizzle-orm';
import { foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { createdAt, deletedAt, updatedAt } from '../_columns';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const departments = pgTable(
  'Department',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    parentId: uuid('parentId'),
    name: text('name').notNull(),
    code: text('code'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex('Department_tenantId_id_unique').on(table.tenantId, table.id),
    uniqueIndex('Department_tenantId_name_active_unique')
      .on(table.tenantId, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} IS NULL`),
    index('Department_tenantId_parentId_idx').on(table.tenantId, table.parentId),
    foreignKey({
      columns: [table.tenantId, table.parentId],
      foreignColumns: [table.tenantId, table.id],
      name: 'Department_tenantId_parentId_fk',
    }).onDelete('set null'),
  ],
);

// scope: tenant
export const shifts = pgTable(
  'Shift',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    startTime: text('startTime').notNull(),
    endTime: text('endTime').notNull(),
    timezone: text('timezone').notNull().default('UTC'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('Shift_tenantId_id_unique').on(table.tenantId, table.id),
    uniqueIndex('Shift_tenantId_name_unique').on(table.tenantId, sql`lower(${table.name})`),
  ],
);

export type Department = typeof departments.$inferSelect;
export type NewDepartment = typeof departments.$inferInsert;
export type Shift = typeof shifts.$inferSelect;
export type NewShift = typeof shifts.$inferInsert;
