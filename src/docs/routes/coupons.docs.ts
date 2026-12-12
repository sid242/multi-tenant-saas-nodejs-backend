import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import { assignSubscriptionDto } from '@/modules/billing/billing.dto';
import {
  couponParamDto,
  couponQueryDto,
  createCouponDto,
  updateCouponDto,
  validateCouponDto,
} from '@/modules/coupons/coupons.dto';

export function registerCouponDocs(registry: OpenAPIRegistry) {
  const errors = {
    400: errorResponse('Invalid coupon input'),
    401: errorResponse('Authentication required'),
    403: errorResponse('Permission denied'),
    404: errorResponse('Coupon not found'),
    409: errorResponse('Coupon has usage or reservations'),
    429: errorResponse('Rate limit exceeded'),
  };
  for (const entry of [
    {
      method: 'post' as const,
      path: '/api/v1/billing/platform/subscriptions/assign',
      summary: 'Grant a subscription (billing:grant_plan)',
      request: { body: { content: { 'application/json': { schema: assignSubscriptionDto } } } },
    },
    {
      method: 'get' as const,
      path: '/api/v1/platform/coupons',
      summary: 'List coupons (coupons:read)',
      request: { query: couponQueryDto },
    },
    {
      method: 'post' as const,
      path: '/api/v1/platform/coupons',
      summary: 'Create coupon (coupons:create; SUPER_ADMIN for 100%)',
      request: { body: { content: { 'application/json': { schema: createCouponDto } } } },
    },
    {
      method: 'get' as const,
      path: '/api/v1/platform/coupons/{id}',
      summary: 'Get coupon and usage (coupons:read)',
      request: { params: couponParamDto },
    },
    {
      method: 'patch' as const,
      path: '/api/v1/platform/coupons/{id}',
      summary: 'Update coupon (coupons:update)',
      request: {
        params: couponParamDto,
        body: { content: { 'application/json': { schema: updateCouponDto } } },
      },
    },
    {
      method: 'delete' as const,
      path: '/api/v1/platform/coupons/{id}',
      summary: 'Soft delete coupon (coupons:delete)',
      request: { params: couponParamDto },
    },
    {
      method: 'get' as const,
      path: '/api/v1/platform/coupons/{id}/redemptions',
      summary: 'List coupon redemption history (coupons:read)',
      request: { params: couponParamDto, query: couponQueryDto },
    },
    {
      method: 'post' as const,
      path: '/api/v1/billing/coupons/validate',
      summary: 'Preview a coupon without reserving it (billing:manage)',
      request: { body: { content: { 'application/json': { schema: validateCouponDto } } } },
    },
  ])
    registry.registerPath({
      ...entry,
      tags: ['Coupons'],
      security: [{ [bearerAuth.name]: [] }],
      responses: { 200: successResponse(z.unknown()), ...errors },
    });
}
