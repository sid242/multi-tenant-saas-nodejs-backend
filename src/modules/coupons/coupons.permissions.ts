export const COUPON_PERMISSIONS = {
  READ: 'coupons:read',
  CREATE: 'coupons:create',
  UPDATE: 'coupons:update',
  DELETE: 'coupons:delete',
} as const;

export const couponsModuleDefinition = {
  key: 'coupons',
  name: 'Coupon management',
  description: 'Platform discount codes',
  permissions: Object.values(COUPON_PERMISSIONS).map((key) => ({
    key,
    name: key,
    action: key.split(':')[1] ?? 'read',
    scope: 'PLATFORM' as const,
  })),
};
