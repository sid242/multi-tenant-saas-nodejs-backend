import { Router } from 'express';

import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import {
  couponIpLimiter,
  couponPreviewLimiter,
  couponTenantLimiter,
  internalLimiter,
} from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';

import * as controller from './coupons.controller';
import * as dto from './coupons.dto';
import { COUPON_PERMISSIONS as P } from './coupons.permissions';

export const platformCouponRouter = Router();
platformCouponRouter.use(requirePlatformAuth, internalLimiter);
platformCouponRouter.get(
  '/',
  requirePlatformPermission(P.READ),
  validate({ query: dto.couponQueryDto }),
  controller.list,
);
platformCouponRouter.post(
  '/',
  requirePlatformPermission(P.CREATE),
  validate({ body: dto.createCouponDto }),
  controller.create,
);
platformCouponRouter.get(
  '/:id',
  requirePlatformPermission(P.READ),
  validate({ params: dto.couponParamDto }),
  controller.detail,
);
platformCouponRouter.patch(
  '/:id',
  requirePlatformPermission(P.UPDATE),
  validate({ params: dto.couponParamDto, body: dto.updateCouponDto }),
  controller.update,
);
platformCouponRouter.delete(
  '/:id',
  requirePlatformPermission(P.DELETE),
  validate({ params: dto.couponParamDto }),
  controller.remove,
);
platformCouponRouter.get(
  '/:id/redemptions',
  requirePlatformPermission(P.READ),
  validate({ params: dto.couponParamDto, query: dto.couponQueryDto }),
  controller.history,
);
export const tenantCouponRouter = Router();
tenantCouponRouter.post(
  '/validate',
  requireAuth,
  requireTenant,
  requirePermission('billing:manage'),
  couponIpLimiter,
  couponPreviewLimiter,
  couponTenantLimiter,
  validate({ body: dto.validateCouponDto }),
  controller.preview,
);
