import type { Coupon } from '@/db/schema/billing/coupons';

export function calculateCouponDiscount(
  coupon: Pick<Coupon, 'type' | 'percentOff' | 'amountOffMinor' | 'maxDiscountMinor' | 'currency'>,
  price: number,
  currency: string,
) {
  if (!Number.isSafeInteger(price) || price <= 0) return null;
  if (coupon.type === 'FIXED_AMOUNT' && coupon.currency !== currency) return null;
  let discount =
    coupon.type === 'PERCENT'
      ? Math.floor((price * (coupon.percentOff ?? 0)) / 100)
      : Math.min(coupon.amountOffMinor ?? 0, price);
  if (coupon.type === 'PERCENT' && coupon.maxDiscountMinor != null)
    discount = Math.min(discount, coupon.maxDiscountMinor);
  const final = price - discount;
  if (
    discount <= 0 ||
    final < 0 ||
    (final < 100 && !(final === 0 && coupon.type === 'PERCENT' && coupon.percentOff === 100))
  )
    return null;
  return { originalAmountMinor: price, discountMinor: discount, finalAmountMinor: final };
}
