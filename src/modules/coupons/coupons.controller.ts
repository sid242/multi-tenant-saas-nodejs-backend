import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import {
  couponParamDto,
  couponQueryDto,
  createCouponDto,
  updateCouponDto,
  validateCouponDto,
} from './coupons.dto';
import * as repository from './coupons.repository';
import * as service from './coupons.service';

export const list = asyncHandler(async (req, res) => {
  AppResponse.ok(
    await repository.listCoupons(couponQueryDto.parse(req.valid?.query ?? req.query)),
  ).send(res);
});
export const detail = asyncHandler(async (req, res) => {
  const row = await repository.getCoupon(couponParamDto.parse(req.params).id);
  if (!row) throw AppError.notFound('Coupon not found');
  AppResponse.ok(row).send(res);
});
export const history = asyncHandler(async (req, res) => {
  const query = couponQueryDto.parse(req.valid?.query ?? req.query);
  AppResponse.ok(
    await repository.listRedemptions(couponParamDto.parse(req.params).id, query.page, query.limit),
  ).send(res);
});
export const create = asyncHandler(async (req, res) => {
  if (!req.staff) throw AppError.unauthorized();
  AppResponse.created(
    await service.saveCoupon(
      req.staff.id,
      createCouponDto.parse(req.body),
      undefined,
      req.staff.roleKey === 'SUPER_ADMIN',
    ),
  ).send(res);
});
export const update = asyncHandler(async (req, res) => {
  if (!req.staff) throw AppError.unauthorized();
  AppResponse.ok(
    await service.saveCoupon(
      req.staff.id,
      updateCouponDto.parse(req.body),
      couponParamDto.parse(req.params).id,
      req.staff.roleKey === 'SUPER_ADMIN',
    ),
  ).send(res);
});
export const remove = asyncHandler(async (req, res) => {
  if (!req.staff) throw AppError.unauthorized();
  AppResponse.ok(
    await service.deleteCoupon(req.staff.id, couponParamDto.parse(req.params).id),
  ).send(res);
});
export const preview = asyncHandler(async (req, res) => {
  if (!req.tenant) throw AppError.unauthorized();
  const body = validateCouponDto.parse(req.body);
  AppResponse.ok(
    await service.previewCoupon(req.tenant.id, body.code, body.planKey, body.billingInterval),
  ).send(res);
});
