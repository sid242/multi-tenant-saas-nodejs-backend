import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assignSubscriptionDto } from '@/modules/billing/billing.dto';
import { createCouponDto } from '@/modules/coupons/coupons.dto';
import { calculateCouponDiscount } from '@/modules/coupons/coupons.math';

const percent = {
  type: 'PERCENT',
  percentOff: 33,
  amountOffMinor: null,
  maxDiscountMinor: null,
  currency: null,
};
test('coupon math rounds down and caps percent discounts', () => {
  assert.deepEqual(calculateCouponDiscount(percent, 1001, 'INR'), {
    originalAmountMinor: 1001,
    discountMinor: 330,
    finalAmountMinor: 671,
  });
  assert.equal(
    calculateCouponDiscount({ ...percent, maxDiscountMinor: 200 }, 1001, 'INR')?.discountMinor,
    200,
  );
});
test('only a full percent discount may produce a zero order', () => {
  assert.equal(
    calculateCouponDiscount({ ...percent, percentOff: 100 }, 1000, 'INR')?.finalAmountMinor,
    0,
  );
  assert.equal(calculateCouponDiscount({ ...percent, percentOff: 99 }, 1000, 'INR'), null);
  assert.equal(
    calculateCouponDiscount(
      { ...percent, type: 'FIXED_AMOUNT', percentOff: null, amountOffMinor: 1000, currency: 'INR' },
      1000,
      'INR',
    ),
    null,
  );
  assert.equal(
    calculateCouponDiscount(
      { ...percent, type: 'FIXED_AMOUNT', percentOff: null, amountOffMinor: 100, currency: 'USD' },
      1000,
      'INR',
    ),
    null,
  );
});
test('coupon DTO rejects mismatched values and unlimited full discounts', () => {
  assert.equal(
    createCouponDto.safeParse({ name: 'Bad', type: 'PERCENT', percentOff: 100 }).success,
    false,
  );
  assert.equal(
    createCouponDto.safeParse({ name: 'Bad', type: 'PERCENT', percentOff: 10, amountOffMinor: 200 })
      .success,
    false,
  );
  assert.equal(
    createCouponDto.safeParse({
      name: 'Valid',
      type: 'PERCENT',
      percentOff: 100,
      maxRedemptions: 1,
    }).success,
    true,
  );
});
test('grants require reasons, future ends and strict inputs', () => {
  const base = {
    tenantId: '00000000-0000-4000-8000-000000000001',
    planKey: 'PRO',
    grantType: 'COMPLIMENTARY',
    reason: 'Customer goodwill',
  };
  assert.equal(assignSubscriptionDto.safeParse(base).success, false);
  assert.equal(
    assignSubscriptionDto.safeParse({ ...base, endsAt: new Date(Date.now() + 86400000) }).success,
    true,
  );
  assert.equal(
    assignSubscriptionDto.safeParse({ ...base, grantType: 'PERMANENT', reason: 'short' }).success,
    false,
  );
  assert.equal(
    assignSubscriptionDto.safeParse({ ...base, grantType: 'PERMANENT', prorate: true }).success,
    false,
  );
  assert.equal(assignSubscriptionDto.safeParse({ ...base, endsAt: new Date(0) }).success, false);
});
