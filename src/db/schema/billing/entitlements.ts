import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformStaff } from '../platform/platform-staff';
import { tenants } from '../tenancy/tenants';
import { plans } from './plans';

export type EntitlementType = 'INTEGER' | 'BOOLEAN' | 'STRING';

// scope: primary
export const entitlementDefinitions = pgTable(
  'EntitlementDefinition',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull(), // e.g. 'members.max', 'storage.gb', 'groups.enabled', 'custom_domains.max', 'audit.retention_days', 'api_access.enabled'
    label: text('label').notNull(),
    description: text('description'),
    type: text('type').$type<EntitlementType>().notNull().default('INTEGER'),
    unit: text('unit'), // 'members', 'GB', 'days', etc.
    validation: jsonb('validation').$type<{ min?: number; max?: number; regex?: string }>(),
    defaultValue: jsonb('defaultValue').notNull(),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex('EntitlementDefinition_key_unique').on(table.key)],
);

// scope: primary
export const planEntitlements = pgTable(
  'PlanEntitlement',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    planId: uuid('planId')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    entitlementKey: text('entitlementKey').notNull(),
    value: jsonb('value').notNull(),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('PlanEntitlement_plan_key_unique').on(table.planId, table.entitlementKey),
    index('PlanEntitlement_planId_idx').on(table.planId),
    index('PlanEntitlement_key_idx').on(table.entitlementKey),
  ],
);

// scope: primary
export const tenantEntitlementOverrides = pgTable(
  'TenantEntitlementOverride',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entitlementKey: text('entitlementKey').notNull(),
    value: jsonb('value').notNull(),
    expiresAt: ts('expiresAt'),
    reason: text('reason'),
    createdBy: text('createdBy').notNull().default('system'),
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
    index('TenantEntitlementOverride_tenant_key_idx').on(table.tenantId, table.entitlementKey),
    index('TenantEntitlementOverride_expiresAt_idx').on(table.expiresAt),
  ],
);

// scope: primary
export const tenantUsageRecords = pgTable(
  'TenantUsageRecord',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entitlementKey: text('entitlementKey').notNull(),
    currentUsage: integer('currentUsage').notNull().default(0),
    lastRecordedAt: ts('lastRecordedAt').notNull().defaultNow(),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('TenantUsageRecord_tenant_key_unique').on(table.tenantId, table.entitlementKey),
    index('TenantUsageRecord_tenantId_idx').on(table.tenantId),
  ],
);

// scope: primary
export const billingWebhooks = pgTable(
  'BillingWebhook',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: text('provider').notNull(), // 'stripe', 'razorpay', 'manual'
    eventId: text('eventId').notNull(),
    eventType: text('eventType').notNull(),
    payload: jsonb('payload').notNull(),
    status: text('status').notNull().default('PROCESSED'), // 'PENDING', 'PROCESSED', 'FAILED'
    processedAt: ts('processedAt').notNull().defaultNow(),
    errorMessage: text('errorMessage'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('BillingWebhook_provider_event_unique').on(table.provider, table.eventId),
    index('BillingWebhook_status_idx').on(table.status),
    check(
      'BillingWebhook_provider_check',
      sql`${table.provider} IN ('razorpay', 'stripe', 'manual')`,
    ),
    check(
      'BillingWebhook_status_check',
      sql`${table.status} IN ('RECEIVED', 'PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'IGNORED')`,
    ),
  ],
);

export type EntitlementDefinition = typeof entitlementDefinitions.$inferSelect;
export type NewEntitlementDefinition = typeof entitlementDefinitions.$inferInsert;
export type PlanEntitlement = typeof planEntitlements.$inferSelect;
export type NewPlanEntitlement = typeof planEntitlements.$inferInsert;
export type TenantEntitlementOverride = typeof tenantEntitlementOverrides.$inferSelect;
export type NewTenantEntitlementOverride = typeof tenantEntitlementOverrides.$inferInsert;
export type TenantUsageRecord = typeof tenantUsageRecords.$inferSelect;
export type NewTenantUsageRecord = typeof tenantUsageRecords.$inferInsert;
export type BillingWebhook = typeof billingWebhooks.$inferSelect;
export type NewBillingWebhook = typeof billingWebhooks.$inferInsert;
