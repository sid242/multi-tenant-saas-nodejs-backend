import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { createdAt, updatedAt } from '../_columns';
import { appModules } from '../access/rbac';

export interface PlanUrlAccess {
  path: true;
  subdomain: boolean;
  customDomain: boolean;
}

export interface RazorpayPlanIdsByMode {
  test?: { monthly?: string; yearly?: string };
  live?: { monthly?: string; yearly?: string };
}

export interface PlanLimits {
  maxMembers: number | null;
  maxStorageBytes: number | null;
  maxCustomRoles: number | null;
  urlAccess?: PlanUrlAccess;
}

// scope: primary
export const plans = pgTable(
  'Plan',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull(), // 'FREE', 'PRO', 'ENTERPRISE'
    name: text('name').notNull(),
    description: text('description'),
    priceMonthlyMinor: integer('priceMonthlyMinor').notNull().default(0),
    priceYearlyMinor: integer('priceYearlyMinor').notNull().default(0),
    currency: text('currency').notNull().default('INR'),
    trialDays: integer('trialDays').notNull().default(14),
    billingInterval: text('billingInterval').notNull().default('MONTHLY'),
    limits: jsonb('limits').$type<PlanLimits>().notNull(),
    isPublic: boolean('isPublic').notNull().default(true),
    isActive: boolean('isActive').notNull().default(true),
    isFeatured: boolean('isFeatured').notNull().default(false),
    badge: text('badge'),
    features: jsonb('features').$type<string[]>().notNull().default([]),
    pricePerSeatMinor: integer('pricePerSeatMinor').notNull().default(0),
    includedSeats: integer('includedSeats').notNull().default(1),
    version: integer('version').notNull().default(1),
    ctaLabel: text('ctaLabel').default('Get Started'),
    sortOrder: integer('sortOrder').notNull().default(0),
    razorpayPlanIdMonthly: text('razorpayPlanIdMonthly'),
    razorpayPlanIdYearly: text('razorpayPlanIdYearly'),
    razorpayPlanIds: jsonb('razorpayPlanIds').$type<RazorpayPlanIdsByMode>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('Plan_key_unique').on(table.key),
    index('Plan_isActive_idx').on(table.isActive),
    index('Plan_sortOrder_idx').on(table.sortOrder),
    check(
      'Plan_billingInterval_check',
      sql`${table.billingInterval} IN ('MONTHLY', 'ANNUAL', 'YEARLY', 'LIFETIME')`,
    ),
  ],
);

// scope: primary
export const planModules = pgTable(
  'PlanModule',
  {
    planId: uuid('planId')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    moduleId: uuid('moduleId')
      .notNull()
      .references(() => appModules.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.planId, table.moduleId], name: 'PlanModule_pkey' }),
    index('PlanModule_moduleId_idx').on(table.moduleId),
  ],
);

export type Plan = typeof plans.$inferSelect;
export type NewPlan = typeof plans.$inferInsert;
export type PlanModule = typeof planModules.$inferSelect;
export type NewPlanModule = typeof planModules.$inferInsert;

export const publicPlan = {
  id: plans.id,
  key: plans.key,
  name: plans.name,
  description: plans.description,
  priceMonthlyMinor: plans.priceMonthlyMinor,
  priceYearlyMinor: plans.priceYearlyMinor,
  currency: plans.currency,
  trialDays: plans.trialDays,
  billingInterval: plans.billingInterval,
  limits: plans.limits,
  isPublic: plans.isPublic,
  isActive: plans.isActive,
  isFeatured: plans.isFeatured,
  badge: plans.badge,
  features: plans.features,
  pricePerSeatMinor: plans.pricePerSeatMinor,
  includedSeats: plans.includedSeats,
  version: plans.version,
  ctaLabel: plans.ctaLabel,
  sortOrder: plans.sortOrder,
};

export type PublicPlan = typeof publicPlan;
