import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import { users } from '../identity/users';
import { platformStaff } from '../platform/platform-staff';
import { tenants } from '../tenancy/tenants';
import { payments } from './payments';

// scope: primary
export const coupons = pgTable(
  'Coupon',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    type: text('type').notNull(),
    percentOff: integer('percentOff'),
    amountOffMinor: integer('amountOffMinor'),
    currency: text('currency'),
    maxDiscountMinor: integer('maxDiscountMinor'),
    validFrom: ts('validFrom'),
    validUntil: ts('validUntil'),
    maxRedemptions: integer('maxRedemptions'),
    redeemedCount: integer('redeemedCount').notNull().default(0),
    allowedPlanKeys: text('allowedPlanKeys').array(),
    allowedIntervals: text('allowedIntervals').array(),
    firstPurchaseOnly: boolean('firstPurchaseOnly').notNull().default(true),
    isActive: boolean('isActive').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdByStaffId: uuid('createdByStaffId')
      .notNull()
      .references(() => platformStaff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts('deletedAt'),
  },
  (t) => [
    uniqueIndex('Coupon_code_unique').on(t.code),
    index('Coupon_staff_idx').on(t.createdByStaffId),
    check(
      'Coupon_value_check',
      sql`(${t.type} = 'PERCENT' AND ${t.percentOff} BETWEEN 1 AND 100 AND ${t.amountOffMinor} IS NULL) OR (${t.type} = 'FIXED_AMOUNT' AND ${t.amountOffMinor} > 0 AND ${t.percentOff} IS NULL AND ${t.currency} IS NOT NULL)`,
    ),
    check(
      'Coupon_dates_check',
      sql`${t.validUntil} IS NULL OR ${t.validFrom} IS NULL OR ${t.validUntil} > ${t.validFrom}`,
    ),
    check(
      'Coupon_limits_check',
      sql`${t.redeemedCount} >= 0 AND (${t.maxRedemptions} IS NULL OR ${t.maxRedemptions} > 0) AND (${t.maxDiscountMinor} IS NULL OR ${t.maxDiscountMinor} > 0)`,
    ),
    check('Coupon_code_check', sql`${t.code} ~ '^[A-Z0-9_-]{3,32}$'`),
  ],
);
// scope: primary
export const couponRedemptions = pgTable(
  'CouponRedemption',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    couponId: uuid('couponId')
      .notNull()
      .references(() => coupons.id),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id),
    paymentId: uuid('paymentId')
      .notNull()
      .references(() => payments.id),
    status: text('status').notNull().default('RESERVED'),
    originalAmountMinor: integer('originalAmountMinor').notNull(),
    discountMinor: integer('discountMinor').notNull(),
    finalAmountMinor: integer('finalAmountMinor').notNull(),
    couponVersion: integer('couponVersion').notNull(),
    reservedUntil: ts('reservedUntil').notNull(),
    appliedAt: ts('appliedAt'),
    releasedAt: ts('releasedAt'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('CouponRedemption_payment_unique').on(t.paymentId),
    uniqueIndex('CouponRedemption_live_tenant_unique')
      .on(t.couponId, t.tenantId)
      .where(sql`${t.status} IN ('RESERVED','APPLIED')`),
    index('CouponRedemption_expiry_idx').on(t.status, t.reservedUntil),
    index('CouponRedemption_tenant_idx').on(t.tenantId),
    index('CouponRedemption_user_idx').on(t.userId),
    check('CouponRedemption_status_check', sql`${t.status} IN ('RESERVED','APPLIED','RELEASED')`),
    check(
      'CouponRedemption_amount_check',
      sql`${t.discountMinor} >= 0 AND ${t.finalAmountMinor} >= 0 AND ${t.originalAmountMinor} = ${t.discountMinor} + ${t.finalAmountMinor}`,
    ),
  ],
);
export type Coupon = typeof coupons.$inferSelect;
