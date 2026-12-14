import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import type {
  ListInvoicesQueryDto,
  ListPaymentsQueryDto,
  ListPlansQueryDto,
  ListPlatformInvoicesQueryDto,
  ListPlatformPaymentsQueryDto,
  ListPlatformSubscriptionsQueryDto,
} from './billing.dto';
import * as service from './billing.service';
import { parseAndVerifyRazorpayWebhook } from './providers/razorpay';

// ==========================================
// 1. Public Plans Catalog
// ==========================================

export const getBillingConfig = asyncHandler(async (_req: Request, res: Response) => {
  const config = service.getPublicBillingConfig();
  return AppResponse.ok(config).send(res);
});

export const listPublicPlans = asyncHandler(async (_req: Request, res: Response) => {
  const plans = await service.listPublicPlans();
  return AppResponse.ok(plans).send(res);
});

export const getPlanById = asyncHandler(async (req: Request, res: Response) => {
  const plan = await service.getPlanById(req.params.id as string);
  return AppResponse.ok(plan).send(res);
});

// ==========================================
// 2. Tenant Billing Operations
// ==========================================

export const getTenantBillingOverview = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const overview = await service.getTenantBillingOverview(tenantId);
  return AppResponse.ok(overview).send(res);
});

export const getTenantEntitlements = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const entitlements = await service.getTenantEntitlements(tenantId);
  return AppResponse.ok(entitlements).send(res);
});

export const requestSubscriptionChange = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const result = await service.requestSubscriptionChange(tenantId, userId, req.body);
  return AppResponse.ok(result, result.message).send(res);
});

export const getTenantInvoices = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const result = await service.getTenantInvoices(
    tenantId,
    (req.valid?.query ?? req.query) as ListInvoicesQueryDto,
  );
  return AppResponse.ok(result.items, undefined, {
    total: result.total,
    page: result.page,
    limit: result.limit,
  }).send(res);
});

export const getTenantInvoiceById = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const invoice = await service.getTenantInvoiceById(tenantId, req.params.invoiceId as string);
  return AppResponse.ok(invoice).send(res);
});

export const downloadTenantInvoice = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const result = await service.downloadTenantInvoice(tenantId, req.params.invoiceId as string);
  return AppResponse.ok(result, 'Invoice download URL generated').send(res);
});

export const getTenantInvoiceReceipt = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const { invoiceNumber, html } = await service.renderTenantInvoiceReceiptHtml(
    tenantId,
    req.params.invoiceId as string,
  );
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', `inline; filename="receipt-${invoiceNumber}.html"`);
  return res.status(200).send(html);
});

// ==========================================
// 3. Platform Plans Catalog
// ==========================================

export const listPlatformPlans = asyncHandler(async (req: Request, res: Response) => {
  const plans = await service.listAllPlans((req.valid?.query ?? req.query) as ListPlansQueryDto);
  return AppResponse.ok(plans).send(res);
});

export const createPlan = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const created = await service.createPlan(staffId, req.body, req.id ? String(req.id) : undefined);
  return AppResponse.created(created, 'Plan created successfully').send(res);
});

export const updatePlan = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const updated = await service.updatePlan(
    staffId,
    req.params.id as string,
    req.body,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(updated, 'Plan updated successfully').send(res);
});

// ==========================================
// 4. Platform Subscriptions Management
// ==========================================

export const listPlatformSubscriptions = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformSubscriptions(
    (req.valid?.query ?? req.query) as ListPlatformSubscriptionsQueryDto,
  );
  return AppResponse.ok(result.subscriptions, undefined, {
    total: result.total,
    page: result.page,
    limit: result.limit,
  }).send(res);
});

export const getPlatformTenantSubscription = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.id as string;
  const data = await service.getPlatformTenantSubscription(tenantId);
  return AppResponse.ok(data).send(res);
});

export const assignSubscription = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const result = await service.assignSubscription(
    staffId,
    req.body,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(result, 'Subscription assigned successfully').send(res);
});

export const updatePlatformTenantSubscription = asyncHandler(
  async (req: Request, res: Response) => {
    const staffId = req.staff!.id;
    const tenantId = req.params.id as string;
    const updated = await service.updatePlatformTenantSubscription(
      staffId,
      tenantId,
      req.body,
      req.id ? String(req.id) : undefined,
    );
    return AppResponse.ok(updated, 'Tenant subscription updated successfully').send(res);
  },
);

// ==========================================
// 5. Entitlement Definitions & Overrides
// ==========================================

export const listEntitlementDefinitions = asyncHandler(async (_req: Request, res: Response) => {
  const definitions = await service.listEntitlementDefinitions();
  return AppResponse.ok(definitions).send(res);
});

export const setTenantOverride = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const tenantId = req.params.id as string;
  const override = await service.setTenantOverride(
    staffId,
    tenantId,
    req.body,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(override, 'Entitlement override configured').send(res);
});

export const removeTenantOverride = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const tenantId = req.params.id as string;
  const entitlementKey = req.params.key as string;
  const result = await service.removeTenantOverride(
    staffId,
    tenantId,
    entitlementKey,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(result, 'Entitlement override removed').send(res);
});

// ==========================================
// 6. Webhooks
// ==========================================

export const handleBillingWebhook = asyncHandler(async (req: Request, res: Response) => {
  // 1. Mandatory Razorpay webhook signature header
  const razorpaySig = req.headers['x-razorpay-signature'] as string | undefined;
  if (!razorpaySig) {
    throw AppError.unauthorized('Missing webhook signature');
  }

  // 2. Mandatory Razorpay event ID header (never synthesize with Date.now())
  const eventIdHeader = req.headers['x-razorpay-event-id'] as string | undefined;
  if (!eventIdHeader) {
    throw AppError.badRequest('Missing x-razorpay-event-id header');
  }

  // 3. Payload size safeguard (256kb limit)
  if (req.rawBody && req.rawBody.length > 256 * 1024) {
    throw AppError.badRequest('Webhook payload exceeds 256kb limit');
  }

  // 4. Verify HMAC SHA256 signature against raw body bytes
  const { event } = parseAndVerifyRazorpayWebhook(req);

  // 5. Build verified webhook payload without reading unverified body fields
  const webhookPayload = {
    provider: 'razorpay',
    eventId: eventIdHeader,
    eventType: event.event,
    payload: event as unknown as Record<string, unknown>,
  };

  const result = await service.processBillingWebhook(webhookPayload);
  return AppResponse.ok(result, 'Webhook processed').send(res);
});

// ==========================================
// 7. Platform Invoices Operations
// ==========================================

export const listPlatformInvoices = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformInvoices(
    (req.valid?.query ?? req.query) as ListPlatformInvoicesQueryDto,
  );
  return AppResponse.ok(result.items, undefined, {
    total: result.total,
    page: result.page,
    limit: result.limit,
  }).send(res);
});

export const getPlatformInvoiceById = asyncHandler(async (req: Request, res: Response) => {
  const invoice = await service.getPlatformInvoiceById(req.params.id as string);
  return AppResponse.ok(invoice).send(res);
});

export const getPlatformInvoiceReceipt = asyncHandler(async (req: Request, res: Response) => {
  const { invoiceNumber, html } = await service.renderPlatformInvoiceReceiptHtml(
    req.params.id as string,
  );
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', `inline; filename="receipt-${invoiceNumber}.html"`);
  return res.status(200).send(html);
});

export const createPlatformInvoice = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const created = await service.createPlatformInvoice(
    staffId,
    req.body,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.created(created, 'Invoice generated successfully').send(res);
});

export const updateInvoiceStatus = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const updated = await service.updateInvoiceStatus(
    staffId,
    req.params.id as string,
    req.body.status,
    req.body.paidAt,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(updated, 'Invoice status updated').send(res);
});

// ==========================================
// 8. Razorpay Checkout & Payments (Tenant)
// ==========================================

export const createCheckoutOrder = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const checkout = await service.createTenantOrderCheckout(tenantId, req.body, req.user?.id);
  return AppResponse.created(checkout, 'Checkout order created successfully').send(res);
});

export const verifyOrderPayment = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const result = await service.verifyTenantOrderPayment(tenantId, userId, req.body);
  return AppResponse.ok(result, 'Payment verified and plan activated successfully').send(res);
});

export const createSubscriptionCheckout = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const result = await service.createTenantSubscriptionCheckout(tenantId, req.body);
  return AppResponse.created(result, 'Recurring subscription initialized successfully').send(res);
});

export const verifySubscriptionPayment = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const result = await service.verifyTenantSubscriptionPayment(tenantId, userId, req.body);
  return AppResponse.ok(result, 'Subscription payment verified successfully').send(res);
});

export const cancelSubscription = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const result = await service.cancelTenantSubscription(tenantId, userId, req.body);
  return AppResponse.ok(result, 'Subscription cancellation processed').send(res);
});

export const listTenantPayments = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const result = await service.listTenantPayments(
    tenantId,
    (req.valid?.query ?? req.query) as ListPaymentsQueryDto,
  );
  return AppResponse.ok(result.items, undefined, {
    total: result.total,
    page: result.page,
    limit: result.limit,
  }).send(res);
});

export const getTenantPaymentById = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const payment = await service.getPaymentById(req.params.id as string, tenantId);
  return AppResponse.ok(payment).send(res);
});

// ==========================================
// 9. Platform Payments & Refunds Operations
// ==========================================

export const listPlatformPayments = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformPayments(
    (req.valid?.query ?? req.query) as ListPlatformPaymentsQueryDto,
  );
  return AppResponse.ok(result.items, undefined, {
    total: result.total,
    page: result.page,
    limit: result.limit,
  }).send(res);
});

export const getPlatformPaymentById = asyncHandler(async (req: Request, res: Response) => {
  const payment = await service.getPaymentById(req.params.id as string);
  return AppResponse.ok(payment).send(res);
});

export const issuePaymentRefund = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const refund = await service.issuePaymentRefund(
    staffId,
    req.params.id as string,
    req.body,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(refund, 'Payment refund processed successfully').send(res);
});

export const overrideTenantEntitlements = asyncHandler(async (req: Request, res: Response) => {
  const staffId = req.staff!.id;
  const tenantId = req.params.id as string;
  const updated = await service.overrideTenantEntitlements(
    staffId,
    tenantId,
    req.body,
    req.id ? String(req.id) : undefined,
  );
  return AppResponse.ok(updated, 'Manual tenant entitlement override applied').send(res);
});
