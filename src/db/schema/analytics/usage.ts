import { bigint, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const usageEvents = pgTable(
  'UsageEvent',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    meter: text('meter').notNull(), // 'members.active' | 'storage.bytes' | 'api.requests' | 'emails.sent' | 'webhooks.deliveries' | 'sso.logins'
    quantity: bigint('quantity', { mode: 'number' }).notNull().default(1),
    unit: text('unit').notNull().default('count'),
    occurredAt: ts('occurredAt').notNull().defaultNow(),
    actorMemberId: uuid('actorMemberId').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    resourceType: text('resourceType'),
    resourceId: text('resourceId'),
    idempotencyKey: text('idempotencyKey'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('UsageEvent_idempotency_idx').on(table.idempotencyKey),
    index('UsageEvent_tenant_meter_date_idx').on(table.tenantId, table.meter, table.occurredAt),
    index('UsageEvent_tenant_occurredAt_idx').on(table.tenantId, table.occurredAt),
  ],
);

export type UsageEvent = typeof usageEvents.$inferSelect;
export type NewUsageEvent = typeof usageEvents.$inferInsert;

// scope: tenant
export const usageDaily = pgTable(
  'UsageDaily',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    meter: text('meter').notNull(),
    date: text('date').notNull(), // 'YYYY-MM-DD'
    quantity: bigint('quantity', { mode: 'number' }).notNull().default(0),
    unit: text('unit').notNull().default('count'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('UsageDaily_tenant_meter_date_idx').on(table.tenantId, table.meter, table.date),
    index('UsageDaily_tenantId_date_idx').on(table.tenantId, table.date),
  ],
);

export type UsageDaily = typeof usageDaily.$inferSelect;
export type NewUsageDaily = typeof usageDaily.$inferInsert;
