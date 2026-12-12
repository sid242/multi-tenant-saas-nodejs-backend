import { z } from 'zod';

import { COUPON_TYPES } from './coupons.constants';

export const couponCodeDto = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{3,32}$/);
export const couponFieldsDto = z
  .object({
    code: couponCodeDto.optional(),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(1000).nullable().optional(),
    type: z.enum(COUPON_TYPES),
    percentOff: z.number().int().min(1).max(100).nullable().optional(),
    amountOffMinor: z.number().int().positive().nullable().optional(),
    currency: z.string().length(3).toUpperCase().nullable().optional(),
    maxDiscountMinor: z.number().int().positive().nullable().optional(),
    validFrom: z.coerce.date().nullable().optional(),
    validUntil: z.coerce.date().nullable().optional(),
    maxRedemptions: z.number().int().positive().nullable().optional(),
    allowedPlanKeys: z.array(z.string().trim().toUpperCase().min(1)).nullable().optional(),
    allowedIntervals: z
      .array(z.enum(['MONTHLY', 'ANNUAL']))
      .nullable()
      .optional(),
    firstPurchaseOnly: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export const createCouponDto = couponFieldsDto.superRefine((v, c) => {
  if (
    v.type === 'PERCENT'
      ? !v.percentOff || v.amountOffMinor != null
      : !v.amountOffMinor || v.percentOff != null || !v.currency
  )
    c.addIssue({ code: 'custom', message: 'Invalid discount value' });
  if (v.validFrom && v.validUntil && v.validUntil <= v.validFrom)
    c.addIssue({ code: 'custom', message: 'Invalid date range' });
  if (v.percentOff === 100 && !v.maxRedemptions)
    c.addIssue({ code: 'custom', message: '100% coupons require a redemption limit' });
});
export const updateCouponDto = couponFieldsDto.partial().strict();
export const couponParamDto = z.object({ id: z.string().uuid() });
export const couponQueryDto = z.object({
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  active: z.enum(['true', 'false']).optional(),
});
export const validateCouponDto = z
  .object({
    code: couponCodeDto,
    planKey: z.string().trim().toUpperCase(),
    billingInterval: z.enum(['MONTHLY', 'ANNUAL']),
  })
  .strict();
export type CreateCouponDto = z.infer<typeof createCouponDto>;
