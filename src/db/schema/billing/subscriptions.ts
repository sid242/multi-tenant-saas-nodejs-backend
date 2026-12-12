import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import { actorTypeEnum, subscriptionStatusEnum } from '../enums';
import { platformStaff } from '../platform/platform-staff';
import { tenants } from '../tenancy/tenants';
import { plans } from './plans';

// scope: primary
export const subscriptions = pgTable(
  'Subscription',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('planId')
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
    status: subscriptionStatusEnum('status').notNull().default('TRIALING'),
    trialEndsAt: ts('trialEndsAt'),
    currentPeriodStart: ts('currentPeriodStart').notNull().defaultNow(),
    currentPeriodEnd: ts('currentPeriodEnd'),
    cancelAtPeriodEnd: boolean('cancelAtPeriodEnd').notNull().default(false),
    billingEmail: text('billingEmail'),
    billingInterval: text('billingInterval').notNull().default('MONTHLY'),
    seatCount: integer('seatCount').notNull().default(1),
    priceSnapshotMinor: integer('priceSnapshotMinor'),
    currency: text('currency').notNull().default('INR'),
    pausedAt: ts('pausedAt'),
    canceledAt: ts('canceledAt'),
    cancelReason: text('cancelReason'),
    defaultPaymentMethodId: text('defaultPaymentMethodId'),
    couponId: text('couponId'),
    scheduledPlanId: uuid('scheduledPlanId').references(() => plans.id, { onDelete: 'set null' }),
    taxIdSnapshot: text('taxIdSnapshot'),
    internalNotes: text('internalNotes'),
    isComplimentary: boolean('isComplimentary').notNull().default(false),
    grantReason: text('grantReason'),
    grantedByStaffId: uuid('grantedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    provider: text('provider').notNull().default('manual'),
    mode: text('mode').notNull().default('test'),
    providerCustomerId: text('providerCustomerId'),
    providerSubscriptionId: text('providerSubscriptionId'),
    metadata: jsonb('metadata'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('Subscription_tenantId_id_unique').on(table.tenantId, table.id),
    uniqueIndex('Subscription_tenantId_active_unique')
      .on(table.tenantId)
      .where(sql`${table.status} IN ('TRIALING', 'ACTIVE', 'PAST_DUE')`),
    index('Subscription_tenantId_idx').on(table.tenantId),
    index('Subscription_planId_idx').on(table.planId),
    index('Subscription_status_idx').on(table.status),
    check(
      'Subscription_billingInterval_check',
      sql`${table.billingInterval} IN ('MONTHLY', 'ANNUAL', 'YEARLY', 'LIFETIME')`,
    ),
    check(
      'Subscription_provider_check',
      sql`${table.provider} IN ('razorpay', 'stripe', 'manual')`,
    ),
    check('Subscription_mode_check', sql`${table.mode} IN ('test', 'live')`),
  ],
);

// scope: primary
export const subscriptionEvents = pgTable(
  'SubscriptionEvent',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subscriptionId: uuid('subscriptionId').notNull(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // 'CREATED', 'PLAN_CHANGED', 'CANCELED', 'EXPIRED', 'CHANGE_REQUESTED'
    fromPlanId: uuid('fromPlanId').references(() => plans.id, { onDelete: 'set null' }),
    toPlanId: uuid('toPlanId').references(() => plans.id, { onDelete: 'set null' }),
    actorType: actorTypeEnum('actorType').notNull().default('USER'),
    actorId: text('actorId').notNull(),
    metadata: jsonb('metadata'),
    createdAt: createdAt(),
  },
  (table) => [
    index('SubscriptionEvent_tenantId_idx').on(table.tenantId),
    foreignKey({
      name: 'SubscriptionEvent_tenant_subscription_fk',
      columns: [table.tenantId, table.subscriptionId],
      foreignColumns: [subscriptions.tenantId, subscriptions.id],
    }).onDelete('cascade'),
    index('SubscriptionEvent_subscriptionId_idx').on(table.subscriptionId),
    index('SubscriptionEvent_createdAt_idx').on(table.createdAt),
  ],
);

export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;
export type SubscriptionEvent = typeof subscriptionEvents.$inferSelect;
export type NewSubscriptionEvent = typeof subscriptionEvents.$inferInsert;

export const publicSubscription = {
  id: subscriptions.id,
  tenantId: subscriptions.tenantId,
  planId: subscriptions.planId,
  status: subscriptions.status,
  trialEndsAt: subscriptions.trialEndsAt,
  currentPeriodStart: subscriptions.currentPeriodStart,
  currentPeriodEnd: subscriptions.currentPeriodEnd,
  cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
  billingEmail: subscriptions.billingEmail,
  billingInterval: subscriptions.billingInterval,
  seatCount: subscriptions.seatCount,
  priceSnapshotMinor: subscriptions.priceSnapshotMinor,
  currency: subscriptions.currency,
  pausedAt: subscriptions.pausedAt,
  canceledAt: subscriptions.canceledAt,
  cancelReason: subscriptions.cancelReason,
  defaultPaymentMethodId: subscriptions.defaultPaymentMethodId,
  couponId: subscriptions.couponId,
  isComplimentary: subscriptions.isComplimentary,
  grantReason: subscriptions.grantReason,
  scheduledPlanId: subscriptions.scheduledPlanId,
  taxIdSnapshot: subscriptions.taxIdSnapshot,
  provider: subscriptions.provider,
  mode: subscriptions.mode,
  createdAt: subscriptions.createdAt,
};
