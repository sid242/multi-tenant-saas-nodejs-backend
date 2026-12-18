import { z } from 'zod';

import { INVOICE_STATUS, INVOICE_STATUSES } from './invoice.constants';

export const urlAccessDto = z.object({
  path: z.literal(true),
  subdomain: z.boolean(),
  customDomain: z.boolean(),
});

export type UrlAccessDto = z.infer<typeof urlAccessDto>;

export const planLimitsDto = z.object({
  maxMembers: z.number().int().min(1).nullable(),
  maxStorageBytes: z.number().int().min(0).nullable(),
  maxCustomRoles: z.number().int().min(0).nullable(),
  urlAccess: urlAccessDto.default({ path: true, subdomain: false, customDomain: false }),
});

export type PlanLimitsDto = z.infer<typeof planLimitsDto>;

export const createPlanDto = z.object({
  key: z.string().trim().min(2).max(50).toUpperCase(),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(255).optional(),
  priceMonthlyMinor: z.coerce.number().int().min(0).default(0),
  priceYearlyMinor: z.coerce.number().int().min(0).default(0),
  currency: z.string().trim().length(3).toUpperCase().default('INR'),
  trialDays: z.coerce.number().int().min(0).default(14),
  billingInterval: z.enum(['MONTHLY', 'ANNUAL', 'LIFETIME']).default('MONTHLY'),
  limits: planLimitsDto,
  entitlements: z.record(z.string(), z.unknown()).optional(),
  moduleKeys: z.array(z.string()).optional(),
  isPublic: z.boolean().default(true),
  isActive: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  badge: z.string().trim().max(50).optional(),
  features: z.array(z.string()).default([]),
  pricePerSeatMinor: z.coerce.number().int().min(0).default(0),
  includedSeats: z.coerce.number().int().min(1).default(1),
  version: z.coerce.number().int().min(1).default(1),
  ctaLabel: z.string().trim().max(50).default('Get Started'),
  sortOrder: z.coerce.number().int().default(0),
});

export const updatePlanDto = createPlanDto
  .extend({
    priceMonthlyMinor: createPlanDto.shape.priceMonthlyMinor.removeDefault(),
    priceYearlyMinor: createPlanDto.shape.priceYearlyMinor.removeDefault(),
    currency: z.string().trim().length(3).toUpperCase(),
    trialDays: createPlanDto.shape.trialDays.removeDefault(),
    billingInterval: createPlanDto.shape.billingInterval.removeDefault(),
    isPublic: createPlanDto.shape.isPublic.removeDefault(),
    isActive: createPlanDto.shape.isActive.removeDefault(),
    isFeatured: createPlanDto.shape.isFeatured.removeDefault(),
    features: createPlanDto.shape.features.removeDefault(),
    pricePerSeatMinor: createPlanDto.shape.pricePerSeatMinor.removeDefault(),
    includedSeats: createPlanDto.shape.includedSeats.removeDefault(),
    version: createPlanDto.shape.version.removeDefault(),
    ctaLabel: createPlanDto.shape.ctaLabel.removeDefault(),
    sortOrder: createPlanDto.shape.sortOrder.removeDefault(),
  })
  .partial();

export const planIdParamDto = z.object({
  id: z.string().uuid(),
});

export const listPlansQueryDto = z.object({
  search: z.string().trim().optional(),
  status: z.enum(['active', 'inactive', 'all']).optional(),
  billingInterval: z.enum(['MONTHLY', 'ANNUAL', 'LIFETIME', 'ALL']).optional(),
  currency: z.string().trim().optional(),
  minPriceMinor: z.coerce.number().int().min(0).optional(),
  maxPriceMinor: z.coerce.number().int().min(0).optional(),
  entitlement: z.string().trim().optional(),
  createdAfter: z.coerce.date().optional(),
  createdBefore: z.coerce.date().optional(),
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const tenantSubscriptionParamDto = z.object({
  id: z.string().uuid(),
});

export const updateSubscriptionDto = z.object({
  planKey: z.string().trim().min(1).max(50).toUpperCase().optional(),
  status: z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELED', 'EXPIRED']).optional(),
  currentPeriodStart: z.coerce.date().optional(),
  currentPeriodEnd: z.coerce.date().optional(),
  trialEndsAt: z.coerce.date().optional(),
  cancelAtPeriodEnd: z.boolean().optional(),
  billingEmail: z.string().email().optional(),
  billingInterval: z.enum(['MONTHLY', 'ANNUAL', 'LIFETIME']).optional(),
  seatCount: z.coerce.number().int().min(1).optional(),
  internalNotes: z.string().trim().max(1000).optional(),
});

export const assignSubscriptionDto = z
  .object({
    tenantId: z.string().uuid(),
    planKey: z.string().trim().min(1).max(50).toUpperCase(),
    startDate: z.coerce.date().optional(),
    grantType: z.enum(['TRIAL', 'COMPLIMENTARY', 'PERMANENT']),
    endsAt: z.coerce
      .date()
      .refine((value) => value > new Date(), 'End date must be in the future')
      .optional(),
    reason: z.string().trim().min(10).max(1000).optional(),
    cancelProviderSubscription: z.enum(['AT_PERIOD_END', 'IMMEDIATELY']).optional(),
    billingInterval: z.enum(['MONTHLY', 'ANNUAL', 'LIFETIME']).default('MONTHLY'),
    billingEmail: z.string().email().optional(),
    seatCount: z.coerce.number().int().min(1).default(1),
    internalNotes: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.grantType === 'COMPLIMENTARY' && !value.endsAt)
      context.addIssue({ code: 'custom', path: ['endsAt'], message: 'GRANT_END_DATE_REQUIRED' });
    if (value.grantType !== 'TRIAL' && !value.reason)
      context.addIssue({ code: 'custom', path: ['reason'], message: 'GRANT_REASON_REQUIRED' });
    if (value.endsAt && value.startDate && value.endsAt <= value.startDate)
      context.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'End date must follow start date',
      });
  });

export const listPlatformSubscriptionsQueryDto = z.object({
  complimentary: z.enum(['true', 'false']).optional(),
  tenantId: z.string().uuid().optional(),
  planKey: z.string().trim().optional(),
  status: z
    .enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELED', 'EXPIRED', 'ALL'])
    .optional(),
  billingInterval: z.enum(['MONTHLY', 'ANNUAL', 'LIFETIME', 'ALL']).optional(),
  periodEndBefore: z.coerce.date().optional(),
  periodEndAfter: z.coerce.date().optional(),
  trialEndBefore: z.coerce.date().optional(),
  trialEndAfter: z.coerce.date().optional(),
  provider: z.string().trim().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const subscriptionChangeRequestDto = z.object({
  targetPlanKey: z.string().trim().min(1).max(50).toUpperCase(),
  reason: z.string().trim().max(500).optional(),
});

export const setTenantEntitlementOverrideDto = z.object({
  entitlementKey: z.string().trim().min(1).max(100),
  value: z.unknown(),
  expiresAt: z.coerce.date().optional().nullable(),
  reason: z.string().trim().max(500).optional(),
});

export const billingWebhookDto = z.object({
  provider: z.string().trim().min(1).default('manual'),
  eventId: z.string().trim().min(1),
  eventType: z.string().trim().min(1),
  payload: z.record(z.string(), z.unknown()),
});

export const invoiceLineItemDto = z.object({
  description: z.string().trim().min(1).max(255),
  quantity: z.coerce.number().int().min(1).default(1),
  unitPriceCents: z.coerce.number().int().min(0),
  totalCents: z.coerce.number().int().min(0),
});

export const listInvoicesQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(INVOICE_STATUSES).optional(),
});

export const listPlatformInvoicesQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  tenantId: z.string().uuid().optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
});

export const invoiceIdParamDto = z.object({
  id: z.string().uuid(),
});

export const createInvoiceDto = z.object({
  tenantId: z.string().uuid(),
  planId: z.string().uuid().optional(),
  subscriptionId: z.string().uuid().optional(),
  amountCents: z.coerce.number().int().min(0),
  taxCents: z.coerce.number().int().min(0).default(0),
  currency: z.string().trim().length(3).toUpperCase().default('INR'),
  lineItems: z.array(invoiceLineItemDto).min(1),
  billingPeriodStart: z.coerce.date().optional(),
  billingPeriodEnd: z.coerce.date().optional(),
  dueDate: z.coerce.date().optional(),
  status: z
    .enum([INVOICE_STATUS.DRAFT, INVOICE_STATUS.OPEN, INVOICE_STATUS.PAID])
    .default(INVOICE_STATUS.OPEN),
});

export const updateInvoiceStatusDto = z.object({
  status: z.enum(INVOICE_STATUSES),
  paidAt: z.coerce.date().optional(),
});

// ==========================================
// Razorpay Checkout, Subscriptions & Payments
// ==========================================

export const checkoutOrderDto = z.object({
  couponCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,32}$/)
    .optional(),
  planKey: z.string().trim().min(1).max(50).toUpperCase(),
  billingInterval: z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
});

export const verifyOrderPaymentDto = z.object({
  razorpay_order_id: z.string().trim().min(1),
  razorpay_payment_id: z.string().trim().min(1),
  razorpay_signature: z.string().trim().min(1),
});

export const checkoutSubscriptionDto = z.object({
  planKey: z.string().trim().min(1).max(50).toUpperCase(),
  billingInterval: z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
  totalCount: z.coerce.number().int().min(1).max(120).default(12),
});

export const verifySubscriptionPaymentDto = z.object({
  razorpay_subscription_id: z.string().trim().min(1),
  razorpay_payment_id: z.string().trim().min(1),
  razorpay_signature: z.string().trim().min(1),
});

export const cancelSubscriptionDto = z.object({
  immediately: z.boolean().default(false),
  reason: z.string().trim().max(500).optional(),
});

export const listPaymentsQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().trim().optional(),
});

export const listPlatformPaymentsQueryDto = listPaymentsQueryDto.extend({
  tenantId: z.string().uuid().optional(),
  providerOrderId: z.string().trim().optional(),
  providerPaymentId: z.string().trim().optional(),
  search: z.string().trim().max(120).optional(),
});

export const paymentIdParamDto = z.object({
  id: z.string().uuid(),
});

export const issueRefundDto = z.object({
  amountMinor: z.coerce.number().int().min(1).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const overrideEntitlementsDto = z.object({
  planKey: z.string().trim().min(1).max(50).toUpperCase().optional(),
  status: z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELED', 'EXPIRED']).optional(),
  currentPeriodEnd: z.coerce.date().optional(),
  reason: z.string().trim().min(5).max(500),
});

export type CreatePlanDto = z.infer<typeof createPlanDto>;
export type UpdatePlanDto = z.infer<typeof updatePlanDto>;
export type ListPlansQueryDto = z.infer<typeof listPlansQueryDto>;
export type UpdateSubscriptionDto = z.infer<typeof updateSubscriptionDto>;
export type AssignSubscriptionDto = z.infer<typeof assignSubscriptionDto>;
export type ListPlatformSubscriptionsQueryDto = z.infer<typeof listPlatformSubscriptionsQueryDto>;
export type SubscriptionChangeRequestDto = z.infer<typeof subscriptionChangeRequestDto>;
export type SetTenantEntitlementOverrideDto = z.infer<typeof setTenantEntitlementOverrideDto>;
export type BillingWebhookDto = z.infer<typeof billingWebhookDto>;
export type ListInvoicesQueryDto = z.infer<typeof listInvoicesQueryDto>;
export type ListPlatformInvoicesQueryDto = z.infer<typeof listPlatformInvoicesQueryDto>;
export type CreateInvoiceDto = z.infer<typeof createInvoiceDto>;
export type UpdateInvoiceStatusDto = z.infer<typeof updateInvoiceStatusDto>;
export type CheckoutOrderDto = z.infer<typeof checkoutOrderDto>;
export type VerifyOrderPaymentDto = z.infer<typeof verifyOrderPaymentDto>;
export type CheckoutSubscriptionDto = z.infer<typeof checkoutSubscriptionDto>;
export type VerifySubscriptionPaymentDto = z.infer<typeof verifySubscriptionPaymentDto>;
export type CancelSubscriptionDto = z.infer<typeof cancelSubscriptionDto>;
export type ListPaymentsQueryDto = z.infer<typeof listPaymentsQueryDto>;
export type ListPlatformPaymentsQueryDto = z.infer<typeof listPlatformPaymentsQueryDto>;
export type PaymentIdParamDto = z.infer<typeof paymentIdParamDto>;
export type IssueRefundDto = z.infer<typeof issueRefundDto>;
export type OverrideEntitlementsDto = z.infer<typeof overrideEntitlementsDto>;
