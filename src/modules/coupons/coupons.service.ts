import { randomBytes } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';

import { db, type DbExecutor } from '@/config/db';
import { logger } from '@/config/logger';
import {
  couponRedemptions,
  coupons,
  payments,
  plans,
  platformAuditLogs,
  tenants,
} from '@/db/schema';
import type { Coupon } from '@/db/schema/billing/coupons';
import { AppError } from '@/lib/errors';

import { couponFieldsDto, createCouponDto, type CreateCouponDto } from './coupons.dto';
import { calculateCouponDiscount } from './coupons.math';

export const INVALID_COUPON_MESSAGE = 'This coupon is not available for this purchase.';
export async function saveCoupon(
  staffId: string,
  input: Partial<CreateCouponDto>,
  id?: string,
  superAdmin = false,
) {
  return db.transaction(async (tx) => {
    const [before] = id
      ? await tx
          .select()
          .from(coupons)
          .where(and(eq(coupons.id, id), isNull(coupons.deletedAt)))
          .for('update')
      : [];
    if (id && !before) throw AppError.notFound('Coupon not found');
    const data = createCouponDto.parse(
      couponFieldsDto.strip().parse({
        ...before,
        ...input,
        code: input.code ?? before?.code ?? randomBytes(8).toString('hex').toUpperCase(),
      }),
    );
    if (data.percentOff === 100 && (!before || before.percentOff !== 100) && !superAdmin)
      throw AppError.forbidden('Only super administrators can create 100% coupons');
    if (before) {
      const [used] = await tx
        .select({ id: couponRedemptions.id })
        .from(couponRedemptions)
        .where(eq(couponRedemptions.couponId, before.id))
        .limit(1);
      if (
        used &&
        ['code', 'type', 'percentOff', 'amountOffMinor', 'currency', 'maxDiscountMinor'].some(
          (key) => Reflect.get(data, key) !== Reflect.get(before, key),
        )
      )
        throw AppError.conflict('Discount values cannot change after use');
      if (data.maxRedemptions != null && data.maxRedemptions < before.redeemedCount)
        throw AppError.badRequest('Limit is below existing usage');
    }
    const [after] = before
      ? await tx
          .update(coupons)
          .set({ ...data, version: before.version + 1, updatedAt: new Date() })
          .where(eq(coupons.id, before.id))
          .returning()
      : await tx
          .insert(coupons)
          .values({
            ...data,
            code: data.code ?? randomBytes(8).toString('hex').toUpperCase(),
            createdByStaffId: staffId,
          })
          .returning();
    await tx.insert(platformAuditLogs).values({
      actorStaffId: staffId,
      action: before ? 'coupon.updated' : 'coupon.created',
      targetType: 'coupon',
      targetId: after?.id,
      metadata: { before, after },
    });
    return after;
  });
}
export async function deleteCoupon(staffId: string, id: string) {
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(coupons)
      .where(and(eq(coupons.id, id), isNull(coupons.deletedAt)))
      .for('update');
    if (!before) throw AppError.notFound('Coupon not found');
    const [reserved] = await tx
      .select({ id: couponRedemptions.id })
      .from(couponRedemptions)
      .where(and(eq(couponRedemptions.couponId, id), eq(couponRedemptions.status, 'RESERVED')))
      .limit(1);
    if (reserved) throw AppError.conflict('Coupon has pending reservations');
    await tx
      .update(coupons)
      .set({ deletedAt: new Date(), isActive: false, version: before.version + 1 })
      .where(eq(coupons.id, id));
    await tx.insert(platformAuditLogs).values({
      actorStaffId: staffId,
      action: 'coupon.deleted',
      targetType: 'coupon',
      targetId: id,
      metadata: { before, after: { deleted: true } },
    });
    return { deleted: true };
  });
}
export async function eligibleCoupon(
  executor: DbExecutor,
  coupon: Coupon,
  tenantId: string,
  planKey: string,
  interval: string,
  price: number,
  currency: string,
) {
  const now = new Date();
  const invalid =
    coupon.deletedAt ||
    !coupon.isActive ||
    (coupon.validFrom && coupon.validFrom > now) ||
    (coupon.validUntil && coupon.validUntil <= now) ||
    (coupon.maxRedemptions != null && coupon.redeemedCount >= coupon.maxRedemptions) ||
    (coupon.allowedPlanKeys && !coupon.allowedPlanKeys.includes(planKey)) ||
    (coupon.allowedIntervals && !coupon.allowedIntervals.includes(interval));
  if (invalid) return null;
  const [used] = await executor
    .select({ id: couponRedemptions.id })
    .from(couponRedemptions)
    .where(
      and(
        eq(couponRedemptions.couponId, coupon.id),
        eq(couponRedemptions.tenantId, tenantId),
        sql`${couponRedemptions.status} IN ('RESERVED','APPLIED')`,
      ),
    )
    .limit(1);
  if (used) return null;
  if (coupon.firstPurchaseOnly) {
    const [paid] = await executor
      .select({ id: payments.id })
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, tenantId),
          sql`${payments.status} IN ('PAID','REFUNDED','PARTIALLY_REFUNDED')`,
        ),
      )
      .limit(1);
    if (paid) return null;
  }
  return calculateCouponDiscount(coupon, price, currency);
}
export async function previewCoupon(
  tenantId: string,
  code: string,
  planKey: string,
  interval: string,
) {
  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, code));
  const [plan] = await db
    .select()
    .from(plans)
    .where(and(eq(plans.key, planKey), eq(plans.isActive, true)));
  const price = interval === 'ANNUAL' ? plan?.priceYearlyMinor : plan?.priceMonthlyMinor;
  const discount =
    coupon && plan && price
      ? await eligibleCoupon(db, coupon, tenantId, planKey, interval, price, plan.currency)
      : null;
  if (!discount) {
    logger.info({ tenantId, planKey }, 'Coupon preview rejected');
    return { valid: false, message: INVALID_COUPON_MESSAGE };
  }
  return { valid: true, ...discount };
}
/** Lock ordering is tenant, coupon, then redemption. */
export async function reserveCouponPayment(
  tenantId: string,
  userId: string,
  code: string,
  plan: typeof plans.$inferSelect,
  interval: string,
  mode: string,
) {
  return db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for('update');
    const [coupon] = await tx.select().from(coupons).where(eq(coupons.code, code)).for('update');
    const discount = coupon
      ? await eligibleCoupon(
          tx,
          coupon,
          tenantId,
          plan.key,
          interval,
          interval === 'ANNUAL' ? plan.priceYearlyMinor : plan.priceMonthlyMinor,
          plan.currency,
        )
      : null;
    if (!coupon || !discount) throw AppError.badRequest(INVALID_COUPON_MESSAGE);
    const snapshot = {
      code: coupon.code,
      couponId: coupon.id,
      couponVersion: coupon.version,
      discountMinor: discount.discountMinor,
      originalAmountMinor: discount.originalAmountMinor,
    };
    const [payment] = await tx
      .insert(payments)
      .values({
        tenantId,
        provider: discount.finalAmountMinor === 0 ? 'manual' : 'razorpay',
        mode,
        amountMinor: discount.finalAmountMinor,
        currency: plan.currency,
        status: 'CREATED',
        metadata: {
          planKey: plan.key,
          planId: plan.id,
          billingInterval: interval,
          mode,
          coupon: snapshot,
        },
      })
      .returning();
    if (!payment) throw AppError.internal('Payment creation failed');
    await tx
      .update(coupons)
      .set({ redeemedCount: sql`${coupons.redeemedCount}+1` })
      .where(eq(coupons.id, coupon.id));
    await tx.insert(couponRedemptions).values({
      couponId: coupon.id,
      tenantId,
      userId,
      paymentId: payment.id,
      ...discount,
      couponVersion: coupon.version,
      reservedUntil: new Date(Date.now() + 86400000),
    });
    return payment;
  });
}
export async function releaseCouponReservation(paymentId: string) {
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select()
      .from(couponRedemptions)
      .where(eq(couponRedemptions.paymentId, paymentId));
    if (!candidate) return;
    await tx
      .select({ id: coupons.id })
      .from(coupons)
      .where(eq(coupons.id, candidate.couponId))
      .for('update');
    const [released] = await tx
      .update(couponRedemptions)
      .set({ status: 'RELEASED', releasedAt: new Date() })
      .where(and(eq(couponRedemptions.id, candidate.id), eq(couponRedemptions.status, 'RESERVED')))
      .returning();
    if (released)
      await tx
        .update(coupons)
        .set({ redeemedCount: sql`${coupons.redeemedCount}-1` })
        .where(eq(coupons.id, released.couponId));
  });
}
export async function releaseExpiredCouponReservations() {
  const expired = await db
    .select({ paymentId: couponRedemptions.paymentId })
    .from(couponRedemptions)
    .innerJoin(payments, eq(payments.id, couponRedemptions.paymentId))
    .where(
      and(
        eq(couponRedemptions.status, 'RESERVED'),
        sql`${couponRedemptions.reservedUntil}<now() OR ${payments.status} IN ('FAILED','CANCELED')`,
      ),
    );
  for (const row of expired) await releaseCouponReservation(row.paymentId);
  return expired.length;
}
