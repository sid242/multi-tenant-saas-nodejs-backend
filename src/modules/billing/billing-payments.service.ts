import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import {
  invoices,
  payments,
  subscriptionEvents,
  subscriptions,
  type Payment,
  type Refund,
  type Subscription,
} from '@/db/schema';
import { couponRedemptions } from '@/db/schema/billing/coupons';
import { AppError } from '@/lib/errors';
import { releaseCouponReservation, reserveCouponPayment } from '@/modules/coupons/coupons.service';
import * as platformRepo from '@/modules/platform/platform.repository';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';
import { emitToWorkspaceUser } from '@/sockets/emitter';

import { queueInvoiceGeneratedEmail } from './billing-invoices.service';
import { invalidateTenantBillingCache, onPlanChanged } from './billing-plans-entitlements.service';
import type {
  BillingWebhookDto,
  CheckoutOrderDto,
  CheckoutSubscriptionDto,
  IssueRefundDto,
  ListPaymentsQueryDto,
  ListPlatformPaymentsQueryDto,
  VerifyOrderPaymentDto,
  VerifySubscriptionPaymentDto,
} from './billing.dto';
import { billingRepo } from './billing.repository';
import { calculateGstBreakdown } from './billing.tax';
import { PAYMENT_STATUS } from './payment.constants';
import { DEFAULT_PLAN_KEY } from './plans.defaults';
import { razorpayGateway, type RazorpayWebhookPayload } from './providers/razorpay';
import { RAZORPAY_WEBHOOK_EVENTS } from './providers/razorpay/razorpay.constants';
import { SUBSCRIPTION_STATUS } from './subscription.constants';

// ==========================================
// 5. Webhooks & Idempotent Processing
// ==========================================

type RazorpayInnerPayload = NonNullable<RazorpayWebhookPayload['payload']>;
type RazorpayPaymentEntity = NonNullable<RazorpayInnerPayload['payment']>['entity'];
type RazorpayOrderEntity = NonNullable<RazorpayInnerPayload['order']>['entity'];
type RazorpaySubscriptionEntity = NonNullable<RazorpayInnerPayload['subscription']>['entity'];

async function findLocalPaymentForWebhook(
  pEntity?: RazorpayPaymentEntity,
  oEntity?: RazorpayOrderEntity,
): Promise<Payment | null> {
  const orderId = pEntity?.order_id ?? oEntity?.id;
  const paymentId = pEntity?.id;
  if (orderId) return billingRepo.findPaymentByOrderId(orderId);
  if (paymentId) return billingRepo.findPaymentByPaymentId(paymentId);
  return null;
}

async function handleRazorpayPaymentCaptured(
  pEntity?: RazorpayPaymentEntity,
  oEntity?: RazorpayOrderEntity,
): Promise<void> {
  const localPayment = await findLocalPaymentForWebhook(pEntity, oEntity);
  if (!localPayment) return;

  const orderId = pEntity?.order_id ?? oEntity?.id;
  const notesTenantId = pEntity?.notes?.tenantId ?? oEntity?.notes?.tenantId;
  if (notesTenantId && notesTenantId !== localPayment.tenantId) {
    logger.warn(
      { notesTenantId, localTenantId: localPayment.tenantId, orderId },
      'Razorpay webhook tenant mismatch on payment',
    );
    throw AppError.badRequest('Webhook tenant identity mismatch');
  }

  const eventAmount = Number(pEntity?.amount ?? oEntity?.amount ?? 0);
  const rawCurrency =
    pEntity?.currency ??
    (oEntity && 'currency' in oEntity ? (oEntity as { currency?: string }).currency : undefined) ??
    '';
  const eventCurrency = String(rawCurrency).toUpperCase();
  const hasAmountMismatch = eventAmount > 0 && eventAmount !== localPayment.amountMinor;
  const hasCurrencyMismatch =
    Boolean(eventCurrency) && eventCurrency !== localPayment.currency.toUpperCase();

  if (hasAmountMismatch || hasCurrencyMismatch) {
    logger.warn(
      {
        localPaymentId: localPayment.id,
        expectedAmount: localPayment.amountMinor,
        expectedCurrency: localPayment.currency,
        eventAmount,
        eventCurrency,
      },
      'Payment amount or currency mismatch on webhook',
    );
    await billingRepo.updatePayment(localPayment.id, {
      status: 'FAILED',
      failureCode: 'AMOUNT_MISMATCH',
      failureDescription: `Amount or currency mismatch: received ${eventAmount} ${eventCurrency}, expected ${localPayment.amountMinor} ${localPayment.currency}`,
    });
    return;
  }

  await activatePaidOrder({
    paymentId: localPayment.id,
    providerPaymentId: pEntity?.id,
    paymentMethod: pEntity?.method,
  });
}

async function handleRazorpaySubscriptionActive(
  eventType: string,
  sEntity?: RazorpaySubscriptionEntity,
  pEntity?: RazorpayPaymentEntity,
): Promise<void> {
  const rzpSubId = sEntity?.id;
  const notes = sEntity?.notes ?? {};
  const planKey = notes.planKey;
  const existingSub = rzpSubId ? await billingRepo.findSubscriptionByProviderId(rzpSubId) : null;
  const tenantId = existingSub?.tenantId ?? notes.tenantId;

  if (existingSub && notes.tenantId && existingSub.tenantId !== notes.tenantId) {
    logger.warn(
      { notesTenantId: notes.tenantId, existingTenantId: existingSub.tenantId, rzpSubId },
      'Razorpay webhook tenant mismatch on subscription',
    );
    throw AppError.badRequest('Webhook tenant identity mismatch on subscription');
  }

  if (!rzpSubId || !tenantId) return;

  const mode = razorpayGateway.getRazorpayMode();
  const sub = existingSub ?? (await billingRepo.findTenantSubscription(tenantId));
  if (sub && (sub.provider !== 'razorpay' || sub.providerSubscriptionId !== rzpSubId)) {
    logger.warn({ tenantId, rzpSubId }, 'Ignoring replaced provider subscription webhook');
    return;
  }
  const plan = planKey ? await billingRepo.findPlanByKey(planKey) : null;
  const billingInterval = notes.billingInterval === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
  const currentPeriodStart = sEntity?.current_start
    ? new Date(sEntity.current_start * 1000)
    : new Date();
  const currentPeriodEnd = sEntity?.current_end
    ? new Date(sEntity.current_end * 1000)
    : new Date(Date.now() + (billingInterval === 'ANNUAL' ? 365 : 30) * 86400000);
  const fromPlanId = sub?.planId;

  let activeSubId = sub?.id;
  const targetPlanId = plan?.id ?? sub?.planId;

  if (sub) {
    await billingRepo.updateSubscription(sub.id, {
      status: 'ACTIVE',
      provider: 'razorpay',
      mode,
      providerSubscriptionId: rzpSubId,
      currentPeriodStart,
      currentPeriodEnd,
      planId: targetPlanId,
    });
  } else if (plan) {
    const createdSub = await billingRepo.createSubscription({
      tenantId,
      planId: plan.id,
      status: 'ACTIVE',
      provider: 'razorpay',
      mode,
      providerSubscriptionId: rzpSubId,
      currentPeriodStart,
      currentPeriodEnd,
      billingInterval,
    });
    activeSubId = createdSub.id;
  }

  // On subscription.charged, idempotently record renewal payment, GST invoice, and subscription event
  if (eventType === 'subscription.charged' && pEntity?.id && activeSubId) {
    const existingPayment = await billingRepo.findPaymentByPaymentId(pEntity.id);
    if (!existingPayment || existingPayment.status !== 'PAID') {
      const amountMinor = Number(pEntity.amount ?? 0);
      const currency = (pEntity.currency ?? plan?.currency ?? 'INR').toUpperCase();
      const recorded = await db.transaction(async (tx) => {
        const [locked] = await tx
          .select()
          .from(payments)
          .where(eq(payments.providerPaymentId, pEntity.id))
          .for('update')
          .limit(1);
        if (locked && locked.status === 'PAID') {
          return null;
        }

        const pendingCreated = await billingRepo.findCreatedPaymentByProviderSubscriptionId(
          rzpSubId,
          tx,
        );
        let paidPayment: Payment;
        if (pendingCreated) {
          const updated = await billingRepo.updatePayment(
            pendingCreated.id,
            {
              subscriptionId: activeSubId,
              providerPaymentId: pEntity.id,
              providerInvoiceId: pEntity.invoice_id,
              amountMinor: amountMinor > 0 ? amountMinor : pendingCreated.amountMinor,
              currency,
              mode,
              status: 'PAID',
              paymentMethod: pEntity.method,
              paidAt: new Date(),
              metadata: {
                ...(typeof pendingCreated.metadata === 'object' && pendingCreated.metadata
                  ? pendingCreated.metadata
                  : {}),
                providerSubscriptionId: rzpSubId,
                planKey: plan?.key,
                billingInterval,
              },
            },
            tx,
          );
          paidPayment = updated ?? pendingCreated;
        } else {
          paidPayment = await billingRepo.upsertPayment(
            {
              tenantId,
              subscriptionId: activeSubId,
              provider: 'razorpay',
              mode,
              providerPaymentId: pEntity.id,
              providerInvoiceId: pEntity.invoice_id,
              amountMinor,
              currency,
              status: 'PAID',
              paymentMethod: pEntity.method,
              paidAt: new Date(),
              metadata: {
                providerSubscriptionId: rzpSubId,
                planKey: plan?.key,
                billingInterval,
              },
            },
            tx,
          );
        }

        const gst = calculateGstBreakdown(paidPayment.amountMinor, paidPayment.currency, false);
        const tenant = await tenantsRepo.findTenantById(tenantId);
        const generatedInv = await billingRepo.generateInvoiceNumber(new Date().getFullYear(), tx);
        const resolvedPlan =
          plan ?? (targetPlanId ? await billingRepo.findPlanById(targetPlanId, tx) : null);
        const [invoice] = await tx
          .insert(invoices)
          .values({
            tenantId,
            subscriptionId: activeSubId,
            planId: targetPlanId ?? null,
            invoiceNumber: generatedInv.invoiceNumber,
            invoiceYear: generatedInv.year,
            invoiceSeq: generatedInv.seq,
            amountCents: gst.subtotalMinor,
            taxCents: gst.taxMinor,
            totalCents: paidPayment.amountMinor,
            subtotalMinor: gst.subtotalMinor,
            taxBreakdown: gst.taxBreakdown,
            customerSnapshot: {
              name: tenant?.name ?? 'Workspace',
              email: sub?.billingEmail ?? (tenant?.slug ? `${tenant.slug}@example.com` : ''),
            },
            currency: paidPayment.currency,
            status: 'PAID',
            paidAt: new Date(),
            providerInvoiceId: pEntity.invoice_id ?? null,
            billingPeriodStart: currentPeriodStart,
            billingPeriodEnd: currentPeriodEnd,
            lineItems: [
              {
                description: `${resolvedPlan?.name ?? 'Subscription'} Plan (${billingInterval === 'ANNUAL' ? 'Annual' : 'Monthly'})`,
                quantity: 1,
                unitPriceCents: gst.subtotalMinor,
                totalCents: gst.subtotalMinor,
              },
            ],
            metadata: {
              providerPaymentId: pEntity.id,
              providerSubscriptionId: rzpSubId,
            },
          })
          .returning();

        await tx.insert(subscriptionEvents).values({
          subscriptionId: activeSubId,
          tenantId,
          type: 'RENEWED',
          fromPlanId: fromPlanId ?? null,
          toPlanId: targetPlanId ?? null,
          actorType: 'SYSTEM',
          actorId: 'razorpay_webhook',
          metadata: {
            eventType,
            providerSubscriptionId: rzpSubId,
            providerPaymentId: pEntity.id,
            invoiceId: invoice?.id,
          },
        });

        return { paidPayment, invoice };
      });

      if (recorded) {
        if (recorded.invoice) {
          await queueInvoiceGeneratedEmail(recorded.invoice);
        }
        const tenantMembers = await tenantsRepo.findTenantMembers(tenantId).catch(() => []);
        const adminMember = tenantMembers.find((m) => m.status === 'ACTIVE');
        if (adminMember) {
          emitToWorkspaceUser(tenantId, adminMember.userId, 'billing:payment_success', {
            subscriptionId: rzpSubId,
            paymentId: pEntity.id,
          });
        }
      }
    }
  }

  if (plan) {
    const oldPlan = fromPlanId ? await billingRepo.findPlanById(fromPlanId) : null;
    const oldPlanKey = oldPlan?.key ?? null;
    if (oldPlanKey !== plan.key) {
      await onPlanChanged(tenantId, oldPlanKey, plan.key);
      return;
    }
  }
  await invalidateTenantBillingCache(tenantId);
}

async function handleRazorpaySubscriptionTransition(
  eventType: string,
  status: 'PAST_DUE' | 'CANCELED' | 'ACTIVE',
  sEntity?: RazorpaySubscriptionEntity,
): Promise<void> {
  const rzpSubId = sEntity?.id;
  const notes = sEntity?.notes ?? {};
  const sub = rzpSubId ? await billingRepo.findSubscriptionByProviderId(rzpSubId) : null;
  const tenantId = sub?.tenantId ?? notes.tenantId;
  if (!tenantId) return;

  if (status === 'PAST_DUE') {
    logger.warn(
      { tenantId, rzpSubId, eventType },
      'Subscription halted, paused, or pending payment; dunning alert recorded',
    );
  }
  const activeSub = sub ?? (await billingRepo.findTenantSubscription(tenantId));
  if (
    activeSub &&
    (activeSub.provider !== 'razorpay' || activeSub.providerSubscriptionId !== rzpSubId)
  ) {
    logger.warn({ tenantId, rzpSubId }, 'Ignoring replaced provider subscription status webhook');
    return;
  }
  if (activeSub) {
    const oldPlan = await billingRepo.findPlanById(activeSub.planId);
    const freePlan =
      status === 'CANCELED' ? await billingRepo.findPlanByKey(DEFAULT_PLAN_KEY) : null;

    await billingRepo.updateSubscription(activeSub.id, {
      status: status === 'CANCELED' && freePlan ? 'ACTIVE' : status,
      ...(status === 'CANCELED' && freePlan
        ? { planId: freePlan.id, cancelAtPeriodEnd: false, providerSubscriptionId: null }
        : {}),
    });

    await billingRepo.createSubscriptionEvent({
      subscriptionId: activeSub.id,
      tenantId,
      type: status === 'CANCELED' ? 'CANCELED' : status === 'ACTIVE' ? 'RESUMED' : 'PAST_DUE',
      fromPlanId: activeSub.planId,
      toPlanId: status === 'CANCELED' && freePlan ? freePlan.id : activeSub.planId,
      actorType: 'SYSTEM',
      actorId: 'razorpay_webhook',
      metadata: {
        eventType,
        providerSubscriptionId: rzpSubId,
      },
    });

    if (status === 'CANCELED' && freePlan && oldPlan && oldPlan.key !== freePlan.key) {
      await onPlanChanged(tenantId, oldPlan.key, freePlan.key);
      return;
    }
    await invalidateTenantBillingCache(tenantId);
  }
}

// Serialize provider responses and webhook deliveries against the same payment lock
// used when reserving the refundable balance.
async function reconcileRefund(
  paymentId: string,
  result: {
    localId?: string;
    providerId?: string;
    amountMinor: number;
    currency: string;
    status: 'INITIATED' | 'PROCESSED' | 'FAILED';
    requestedBy?: string;
    requestId?: string;
  },
): Promise<Refund> {
  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .for('update')
      .limit(1);
    if (!payment) throw AppError.notFound('Payment not found');
    const rows = await billingRepo.findRefundsByPaymentId(paymentId, tx);
    const existing =
      rows.find((row) => result.providerId && row.providerRefundId === result.providerId) ??
      rows.find(
        (row) =>
          row.id === result.localId &&
          (!row.providerRefundId || row.providerRefundId === result.providerId),
      );
    if (
      existing &&
      (existing.amountMinor !== result.amountMinor || existing.currency !== result.currency)
    ) {
      throw AppError.conflict('Refund does not match reserved amount and currency');
    }
    if (
      existing?.status === 'PROCESSED' ||
      (existing?.status === 'FAILED' && result.status !== 'PROCESSED')
    ) {
      return existing;
    }
    const fields = {
      providerRefundId: result.providerId,
      processedAt: result.status === 'PROCESSED' ? new Date() : undefined,
      status: result.status,
    };
    const refund = existing
      ? await billingRepo.updateRefund(existing.id, fields, tx)
      : await billingRepo.createRefund(
          {
            paymentId,
            tenantId: payment.tenantId,
            amountMinor: result.amountMinor,
            currency: result.currency,
            provider: 'razorpay',
            requestedBy: result.requestedBy ?? 'razorpay_webhook',
            ...fields,
          },
          tx,
        );
    if (!refund) throw AppError.notFound('Refund not found');
    if (result.status === 'INITIATED') return refund;

    const processed = rows
      .filter((row) => row.id !== refund.id && row.status === 'PROCESSED')
      .reduce(
        (sum, row) => sum + row.amountMinor,
        result.status === 'PROCESSED' ? refund.amountMinor : 0,
      );
    const status =
      processed >= payment.amountMinor ? 'REFUNDED' : processed > 0 ? 'PARTIALLY_REFUNDED' : 'PAID';
    if (payment.status === status) return refund;
    await billingRepo.updatePayment(payment.id, { status }, tx);
    if (status !== 'REFUNDED') return refund;

    const sub = await billingRepo.findTenantSubscription(payment.tenantId, tx);
    const freePlan = await billingRepo.findPlanByKey(DEFAULT_PLAN_KEY, tx);
    if (!freePlan) throw AppError.notFound('Default plan missing during refund settlement');
    if (
      !sub ||
      sub.planId === freePlan.id ||
      (payment.subscriptionId && sub.id !== payment.subscriptionId)
    )
      return refund;
    const oldPlan = await billingRepo.findPlanById(sub.planId, tx);
    await billingRepo.updateSubscription(
      sub.id,
      {
        planId: freePlan.id,
        status: 'ACTIVE',
        cancelAtPeriodEnd: false,
        providerSubscriptionId: null,
      },
      tx,
    );
    await tenantsRepo.updateTenant(payment.tenantId, { plan: freePlan.key }, tx);
    await billingRepo.recordRefundDowngrade(
      {
        tenantId: payment.tenantId,
        paymentId,
        refundId: refund.id,
        oldPlanKey: oldPlan?.key ?? null,
        actorStaffId: refund.requestedByStaffId,
        amountMinor: refund.amountMinor,
        providerSubscriptionId: sub.provider === 'razorpay' ? sub.providerSubscriptionId : null,
        requestId: result.requestId,
      },
      tx,
    );
    return refund;
  });
}

async function dispatchRazorpayWebhookEvent(eventType: string, payload: unknown): Promise<void> {
  const razorpayData = (payload as Partial<RazorpayWebhookPayload> | undefined)?.payload;
  const pEntity = razorpayData?.payment?.entity;
  const oEntity = razorpayData?.order?.entity;
  const sEntity = razorpayData?.subscription?.entity;
  const rEntity = razorpayData?.refund?.entity;

  switch (eventType) {
    case RAZORPAY_WEBHOOK_EVENTS.PAYMENT_CAPTURED:
    case RAZORPAY_WEBHOOK_EVENTS.ORDER_PAID:
      await handleRazorpayPaymentCaptured(pEntity, oEntity);
      break;
    case RAZORPAY_WEBHOOK_EVENTS.PAYMENT_AUTHORIZED: {
      const localPayment = await findLocalPaymentForWebhook(pEntity, oEntity);
      if (localPayment && localPayment.status === PAYMENT_STATUS.CREATED) {
        await billingRepo.updatePayment(localPayment.id, {
          status: PAYMENT_STATUS.AUTHORIZED,
          providerPaymentId: pEntity?.id ?? localPayment.providerPaymentId,
          paymentMethod: pEntity?.method ?? localPayment.paymentMethod,
        });
      }
      break;
    }
    case RAZORPAY_WEBHOOK_EVENTS.PAYMENT_FAILED: {
      const localPayment = await findLocalPaymentForWebhook(pEntity, oEntity);
      if (localPayment) {
        await billingRepo.updatePayment(localPayment.id, {
          status: PAYMENT_STATUS.FAILED,
          providerPaymentId: pEntity?.id ?? localPayment.providerPaymentId,
          failureCode: pEntity?.error_code ?? 'PAYMENT_FAILED',
          failureDescription: pEntity?.error_description ?? 'Payment attempt failed',
        });
        await releaseCouponReservation(localPayment.id);
      } else if (sEntity?.id || pEntity?.notes?.tenantId) {
        const sub = sEntity?.id ? await billingRepo.findSubscriptionByProviderId(sEntity.id) : null;
        const failedTenantId = sub?.tenantId ?? pEntity?.notes?.tenantId;
        if (failedTenantId) {
          logger.warn(
            {
              tenantId: failedTenantId,
              providerPaymentId: pEntity?.id,
              errorCode: pEntity?.error_code,
              errorDescription: pEntity?.error_description,
            },
            'Subscription payment failed via Razorpay webhook',
          );
          await billingRepo.createPayment({
            tenantId: failedTenantId,
            subscriptionId: sub?.id,
            provider: 'razorpay',
            mode: razorpayGateway.getRazorpayMode(),
            providerPaymentId: pEntity?.id,
            providerInvoiceId: pEntity?.invoice_id,
            amountMinor: Number(pEntity?.amount ?? 0),
            currency: (pEntity?.currency ?? 'INR').toUpperCase(),
            status: PAYMENT_STATUS.FAILED,
            paymentMethod: pEntity?.method,
            failureCode: pEntity?.error_code ?? 'PAYMENT_FAILED',
            failureDescription: pEntity?.error_description ?? 'Subscription payment failed',
            metadata: {
              providerSubscriptionId: sEntity?.id,
            },
          });
        }
      }
      break;
    }
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_AUTHENTICATED:
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_ACTIVATED:
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_CHARGED:
      await handleRazorpaySubscriptionActive(eventType, sEntity, pEntity);
      break;
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_HALTED:
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_PENDING:
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_PAUSED:
      await handleRazorpaySubscriptionTransition(eventType, SUBSCRIPTION_STATUS.PAST_DUE, sEntity);
      break;
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_RESUMED:
      await handleRazorpaySubscriptionTransition(eventType, SUBSCRIPTION_STATUS.ACTIVE, sEntity);
      break;
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_CANCELLED:
    case RAZORPAY_WEBHOOK_EVENTS.SUBSCRIPTION_COMPLETED:
      await handleRazorpaySubscriptionTransition(eventType, SUBSCRIPTION_STATUS.CANCELED, sEntity);
      break;
    case RAZORPAY_WEBHOOK_EVENTS.REFUND_CREATED:
    case RAZORPAY_WEBHOOK_EVENTS.REFUND_PROCESSED:
    case RAZORPAY_WEBHOOK_EVENTS.REFUND_FAILED: {
      if (!rEntity?.id || !rEntity.payment_id) break;
      const payment = await billingRepo.findPaymentByPaymentId(rEntity.payment_id);
      if (!payment) break;
      await reconcileRefund(payment.id, {
        localId: rEntity.notes?.localRefundId,
        providerId: rEntity.id,
        amountMinor: rEntity.amount,
        currency: rEntity.currency,
        status:
          eventType === RAZORPAY_WEBHOOK_EVENTS.REFUND_CREATED
            ? 'INITIATED'
            : eventType === RAZORPAY_WEBHOOK_EVENTS.REFUND_PROCESSED
              ? 'PROCESSED'
              : 'FAILED',
      });
      break;
    }
  }
}

/**
 * Verifies, deduplicates, and dispatches incoming payment gateway webhook events idempotently.
 */
export async function processBillingWebhook(dto: BillingWebhookDto) {
  const { provider, eventId, eventType, payload } = dto;

  // 1. Atomic insert first with status 'RECEIVED' to lock eventId
  const inserted = billingRepo.recordWebhookReceived
    ? await billingRepo.recordWebhookReceived({
        provider,
        eventId,
        eventType,
        payload,
      })
    : await billingRepo.createBillingWebhook({
        provider,
        eventId,
        eventType,
        payload,
        status: 'RECEIVED',
      });

  let webhookRecordId: string;
  let activeRecord = inserted;
  if (!inserted) {
    const existing = await billingRepo.findBillingWebhook(provider, eventId);
    if (existing && (existing.status === 'PROCESSED' || existing.status === 'RECEIVED')) {
      return {
        status: 'DUPLICATE_IGNORED',
        idempotent: true,
        eventId,
        processedAt: existing.processedAt,
        record: existing,
      };
    }
    webhookRecordId = existing ? existing.id : '';
    activeRecord = existing;
  } else {
    webhookRecordId = inserted.id;
  }

  try {
    // Only handle authenticated razorpay provider events
    if (provider === 'razorpay') {
      await dispatchRazorpayWebhookEvent(eventType, payload);
    }

    if (webhookRecordId && billingRepo.updateBillingWebhookStatus) {
      await billingRepo.updateBillingWebhookStatus(webhookRecordId, 'PROCESSED', null);
    }

    return {
      status: 'PROCESSED',
      idempotent: false,
      eventId,
      eventType,
      record: activeRecord ?? { id: webhookRecordId, eventId, provider, eventType },
    };
  } catch (err: unknown) {
    if (webhookRecordId) {
      await billingRepo.updateBillingWebhookStatus(
        webhookRecordId,
        'FAILED',
        err instanceof Error ? err.message : 'Webhook processing failed',
      );
    }
    logger.error({ err, eventId, eventType }, 'Billing webhook processing failed');
    throw AppError.internal('Webhook processing failed, retrying');
  }
}

// ==========================================
// 7. Razorpay Checkout, Payments & Refunds
// ==========================================

export interface ActivatePaidOrderParams {
  paymentId?: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  providerSignature?: string;
  paymentMethod?: string;
  actorUserId?: string;
}

export interface ActivatePaidOrderResult {
  success: boolean;
  status: string;
  alreadyProcessed: boolean;
  planKey: string;
  planName: string;
  subscriptionId: string;
  paymentId: string;
  tenantId: string;
}

/**
 * Shared atomic activation function for Razorpay orders (used by both verify endpoint and webhooks).
 * Acquires a SELECT ... FOR UPDATE lock on the payment row to guarantee atomic, once-and-only-once execution.
 */
export async function activatePaidOrder(
  params: ActivatePaidOrderParams,
): Promise<ActivatePaidOrderResult> {
  let postActivationAction: {
    tenantId: string;
    oldPlanKey: string | null;
    newPlanKey: string;
    actorUserId?: string;
    orderId?: string | null;
    paymentId?: string;
    planName: string;
    invoice?: typeof invoices.$inferSelect;
  } | null = null;

  const result = await db.transaction(async (tx) => {
    let payment: Payment | null = null;
    if (params.paymentId) {
      const [row] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, params.paymentId))
        .for('update');
      payment = row ?? null;
    } else if (params.providerOrderId) {
      const [row] = await tx
        .select()
        .from(payments)
        .where(eq(payments.providerOrderId, params.providerOrderId))
        .for('update');
      payment = row ?? null;
    }

    if (!payment) {
      throw AppError.notFound('Payment record not found');
    }

    const meta = (payment.metadata ?? {}) as Record<string, string | undefined>;
    const rawPlanKey = meta.planKey?.trim();
    if (!rawPlanKey && !meta.planId) {
      throw AppError.badRequest('Payment metadata is missing plan information');
    }
    const targetPlanKey = rawPlanKey ? rawPlanKey.toUpperCase() : '';
    const plan =
      (targetPlanKey ? await billingRepo.findPlanByKey(targetPlanKey, tx) : null) ??
      (meta.planId ? await billingRepo.findPlanById(meta.planId, tx) : null);

    if (!plan) {
      throw AppError.notFound(`Plan "${targetPlanKey}" not found`);
    }

    // Idempotency check: if already PAID, return idempotent success
    if (payment.status === 'PAID') {
      const existingSub = await tx
        .select()
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.tenantId, payment.tenantId),
            sql`${subscriptions.status} IN ('TRIALING', 'ACTIVE', 'PAST_DUE')`,
          ),
        )
        .limit(1);

      return {
        success: true,
        status: 'PAID',
        alreadyProcessed: true,
        planKey: plan.key,
        planName: plan.name,
        subscriptionId: payment.subscriptionId ?? existingSub[0]?.id ?? '',
        paymentId: payment.id,
        tenantId: payment.tenantId,
      };
    }

    const couponResult = z
      .object({
        coupon: z
          .object({
            code: z.string(),
            couponId: z.string().uuid(),
            couponVersion: z.number(),
            discountMinor: z.number().int(),
            originalAmountMinor: z.number().int(),
          })
          .optional(),
      })
      .parse(payment.metadata ?? {});
    const couponSnapshot = couponResult.coupon;
    if (couponSnapshot) {
      const [applied] = await tx
        .update(couponRedemptions)
        .set({ status: 'APPLIED', appliedAt: new Date() })
        .where(
          and(
            eq(couponRedemptions.paymentId, payment.id),
            eq(couponRedemptions.status, 'RESERVED'),
          ),
        )
        .returning();
      if (!applied) throw AppError.conflict('Coupon reservation is no longer available');
    }
    const paidAt = new Date();
    const [updatedPayment] = await tx
      .update(payments)
      .set({
        status: 'PAID',
        providerPaymentId: params.providerPaymentId ?? payment.providerPaymentId,
        providerSignature: params.providerSignature ?? payment.providerSignature,
        paymentMethod: params.paymentMethod ?? payment.paymentMethod,
        paidAt,
        updatedAt: paidAt,
      })
      .where(eq(payments.id, payment.id))
      .returning();

    if (!updatedPayment) {
      throw AppError.internal('Failed to update payment status');
    }

    // Period calculation: extend from current period end if still active
    const isAnnual = meta.billingInterval === 'ANNUAL';
    const now = new Date();

    const [existingSub] = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.tenantId, payment.tenantId),
          sql`${subscriptions.status} IN ('TRIALING', 'ACTIVE', 'PAST_DUE')`,
        ),
      )
      .limit(1);

    const baseStart =
      existingSub?.status === 'ACTIVE' &&
      existingSub?.currentPeriodEnd &&
      new Date(existingSub.currentPeriodEnd) > now
        ? new Date(existingSub.currentPeriodEnd)
        : now;

    const currentPeriodStart = baseStart === now ? now : (existingSub?.currentPeriodStart ?? now);
    const currentPeriodEnd = new Date(baseStart.getTime());
    if (isAnnual) {
      currentPeriodEnd.setFullYear(currentPeriodEnd.getFullYear() + 1);
    } else {
      currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);
    }

    const fromPlanId = existingSub?.planId ?? null;
    let subRecord: Subscription;

    if (existingSub) {
      const [updated] = await tx
        .update(subscriptions)
        .set({
          planId: plan.id,
          status: 'ACTIVE',
          currentPeriodStart,
          currentPeriodEnd,
          billingInterval: isAnnual ? 'ANNUAL' : 'MONTHLY',
          cancelAtPeriodEnd: false,
          provider: payment.provider,
          providerSubscriptionId: null,
          couponId: couponSnapshot?.couponId ?? null,
          isComplimentary: payment.amountMinor === 0,
          grantReason: null,
          grantedByStaffId: null,
          mode: payment.mode,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, existingSub.id))
        .returning();
      if (!updated) {
        throw AppError.internal('Failed to update subscription record');
      }
      subRecord = updated;
    } else {
      const [created] = await tx
        .insert(subscriptions)
        .values({
          tenantId: payment.tenantId,
          planId: plan.id,
          status: 'ACTIVE',
          currentPeriodStart,
          currentPeriodEnd,
          billingInterval: isAnnual ? 'ANNUAL' : 'MONTHLY',
          provider: payment.provider,
          providerSubscriptionId: null,
          couponId: couponSnapshot?.couponId ?? null,
          isComplimentary: payment.amountMinor === 0,
          mode: payment.mode,
        })
        .returning();
      if (!created) {
        throw AppError.internal('Failed to create subscription record');
      }
      subRecord = created;
    }

    if (!updatedPayment.subscriptionId) {
      await tx
        .update(payments)
        .set({ subscriptionId: subRecord.id })
        .where(eq(payments.id, updatedPayment.id));
    }

    // Auto-generate invoice with GST breakdown
    const gst = calculateGstBreakdown(payment.amountMinor, payment.currency, false);
    const tenant = await tenantsRepo.findTenantById(payment.tenantId);
    const generatedInv = await billingRepo.generateInvoiceNumber(now.getFullYear(), tx);
    const [invoice] = await tx
      .insert(invoices)
      .values({
        tenantId: payment.tenantId,
        subscriptionId: subRecord.id,
        planId: plan.id,
        invoiceNumber: generatedInv.invoiceNumber,
        invoiceYear: generatedInv.year,
        invoiceSeq: generatedInv.seq,
        amountCents: gst.subtotalMinor,
        taxCents: gst.taxMinor,
        totalCents: payment.amountMinor,
        discountMinor: couponSnapshot?.discountMinor ?? 0,
        subtotalMinor: gst.subtotalMinor,
        taxBreakdown: gst.taxBreakdown,
        customerSnapshot: {
          name: tenant?.name ?? 'Workspace',
          email: tenant?.slug ? `${tenant.slug}@example.com` : '',
        },
        currency: payment.currency,
        status: 'PAID',
        paidAt: now,
        billingPeriodStart: currentPeriodStart,
        billingPeriodEnd: currentPeriodEnd,
        lineItems: [
          ...(couponSnapshot
            ? [
                {
                  description: `Coupon ${couponSnapshot.code}`,
                  quantity: 1,
                  unitPriceCents: -couponSnapshot.discountMinor,
                  totalCents: -couponSnapshot.discountMinor,
                },
              ]
            : []),
          {
            description: `${plan.name} Plan (${isAnnual ? 'Annual' : 'Monthly'})`,
            quantity: 1,
            unitPriceCents: gst.subtotalMinor + (couponSnapshot?.discountMinor ?? 0),
            totalCents: gst.subtotalMinor + (couponSnapshot?.discountMinor ?? 0),
          },
        ],
      })
      .returning();

    if (!invoice) {
      throw AppError.internal('Failed to generate invoice record');
    }

    // Log subscription event
    await tx.insert(subscriptionEvents).values({
      subscriptionId: subRecord.id,
      tenantId: payment.tenantId,
      type: 'PURCHASED',
      fromPlanId,
      toPlanId: plan.id,
      actorType: params.actorUserId ? 'USER' : 'SYSTEM',
      actorId: params.actorUserId ?? 'system',
      metadata: {
        orderId: payment.providerOrderId,
        paymentId: updatedPayment.providerPaymentId,
        planKey: plan.key,
        billingInterval: isAnnual ? 'ANNUAL' : 'MONTHLY',
        invoiceId: invoice.id,
        coupon: couponSnapshot,
      },
    });

    const oldPlan = fromPlanId ? await billingRepo.findPlanById(fromPlanId, tx) : null;

    postActivationAction = {
      tenantId: payment.tenantId,
      oldPlanKey: oldPlan?.key ?? null,
      newPlanKey: plan.key,
      actorUserId: params.actorUserId,
      orderId: payment.providerOrderId,
      paymentId: updatedPayment.providerPaymentId ?? undefined,
      planName: plan.name,
      invoice,
    };

    return {
      success: true,
      status: 'PAID',
      alreadyProcessed: false,
      planKey: plan.key,
      planName: plan.name,
      subscriptionId: subRecord.id,
      paymentId: updatedPayment.id,
      tenantId: payment.tenantId,
    };
  });

  // Post-transaction notifications and cache sync
  if (postActivationAction) {
    const {
      tenantId,
      oldPlanKey,
      newPlanKey,
      actorUserId,
      orderId,
      paymentId,
      planName,
      invoice: generatedInvoice,
    } = postActivationAction;
    if (generatedInvoice) {
      await queueInvoiceGeneratedEmail(generatedInvoice);
    }
    if (oldPlanKey !== newPlanKey) {
      await onPlanChanged(tenantId, oldPlanKey, newPlanKey);
    } else {
      await invalidateTenantBillingCache(tenantId);
    }

    if (actorUserId) {
      emitToWorkspaceUser(tenantId, actorUserId, 'billing:payment_success', {
        orderId,
        paymentId,
        planKey: newPlanKey,
        planName,
      });
    }
  }

  return result;
}

/**
 * Creates tenant order checkout.
 */
export async function createTenantOrderCheckout(
  tenantId: string,
  dto: CheckoutOrderDto,
  actorUserId?: string,
) {
  if (dto.couponCode) {
    const current = await billingRepo.findTenantSubscription(tenantId);
    if (
      current?.provider === 'razorpay' &&
      current?.providerSubscriptionId &&
      ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(current.status)
    ) {
      throw new AppError(
        409,
        'Cancel the active recurring subscription before using a coupon on a one-time order.',
        'PAID_SUBSCRIPTION_ACTIVE',
      );
    }
  }
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant) throw AppError.notFound('Tenant not found');

  const plan = await billingRepo.findPlanByKey(dto.planKey);
  if (!plan) throw AppError.notFound(`Plan "${dto.planKey}" not found`);
  if (!plan.isActive)
    throw AppError.badRequest(`Plan "${dto.planKey}" is not available for purchase`);

  const isAnnual = dto.billingInterval === 'ANNUAL';
  let amountMinor = isAnnual ? plan.priceYearlyMinor : plan.priceMonthlyMinor;

  if (amountMinor <= 0) {
    throw AppError.badRequest('Free plans do not require a checkout payment');
  }
  if (amountMinor < 100) {
    throw AppError.badRequest('Minimum order amount is 100 paise');
  }

  const keyId = env.RAZORPAY_KEY_ID;
  if (!keyId && !dto.couponCode) {
    throw AppError.internal('Razorpay key ID is not configured on the server');
  }

  // Idempotency: reuse existing CREATED payment for same tenant + plan + interval in the last 15 min
  const existingPayment = await billingRepo.findRecentCreatedPayment(
    tenantId,
    plan.key,
    dto.billingInterval,
    15 * 60 * 1000,
  );
  const oldCoupon = z
    .object({ coupon: z.object({ code: z.string() }).optional() })
    .safeParse(existingPayment?.metadata ?? {});
  const sameCoupon =
    oldCoupon.success && (oldCoupon.data.coupon?.code ?? '') === (dto.couponCode ?? '');
  if (existingPayment && !sameCoupon) await releaseCouponReservation(existingPayment.id);
  if (existingPayment && existingPayment.providerOrderId && sameCoupon) {
    return {
      keyId,
      orderId: existingPayment.providerOrderId,
      amountMinor: existingPayment.amountMinor,
      currency: existingPayment.currency,
      planName: plan.name,
      paymentRecordId: existingPayment.id,
    };
  }

  // 1. Create a local pending payment record before calling provider
  const mode = razorpayGateway.getRazorpayMode();
  if (dto.couponCode && !actorUserId)
    throw AppError.unauthorized('User required for coupon checkout');
  const localPayment =
    dto.couponCode && actorUserId
      ? await reserveCouponPayment(
          tenantId,
          actorUserId,
          dto.couponCode,
          plan,
          dto.billingInterval,
          mode,
        )
      : await billingRepo.createPayment({
          tenantId,
          provider: 'razorpay',
          mode,
          amountMinor,
          currency: plan.currency || env.RAZORPAY_CURRENCY || 'INR',
          status: 'CREATED',
          metadata: {
            planKey: plan.key,
            planId: plan.id,
            billingInterval: dto.billingInterval,
            mode,
          },
        });

  amountMinor = localPayment.amountMinor;
  if (amountMinor === 0) {
    await activatePaidOrder({ paymentId: localPayment.id, actorUserId });
    return {
      keyId: '',
      orderId: '',
      amountMinor: 0,
      currency: plan.currency,
      planName: plan.name,
      paymentRecordId: localPayment.id,
      success: true,
    };
  }
  if (!keyId) {
    await releaseCouponReservation(localPayment.id);
    throw AppError.internal('Razorpay key ID is not configured');
  }
  // 2. Call Razorpay Orders API with deterministic receipt
  const receipt = `rcpt_${tenantId.slice(0, 8)}_${localPayment.id.slice(0, 8)}`;
  const order = await razorpayGateway
    .createRazorpayOrder({
      amountMinor,
      currency: plan.currency || env.RAZORPAY_CURRENCY || 'INR',
      receipt,
      notes: {
        tenantId,
        planKey: plan.key,
        billingInterval: dto.billingInterval,
        paymentRecordId: localPayment.id,
      },
    })
    .catch(async (error) => {
      await releaseCouponReservation(localPayment.id);
      await billingRepo.updatePayment(localPayment.id, { status: 'FAILED' });
      throw error;
    });

  // 3. Link provider order ID
  await billingRepo.updatePayment(localPayment.id, {
    providerOrderId: order.id,
  });

  return {
    keyId,
    orderId: order.id,
    amountMinor: order.amount,
    currency: order.currency,
    planName: plan.name,
    paymentRecordId: localPayment.id,
  };
}

/**
 * Verifies tenant order payment.
 */
export async function verifyTenantOrderPayment(
  tenantId: string,
  actorUserId: string,
  dto: VerifyOrderPaymentDto,
) {
  // 1. Find local pending payment record
  const localPayment = await billingRepo.findPaymentByOrderId(dto.razorpay_order_id);
  if (!localPayment || localPayment.tenantId !== tenantId) {
    throw AppError.notFound('Payment order not found for this workspace');
  }

  // 2. If already marked paid, return success idempotently
  if (localPayment.status === 'PAID') {
    return {
      success: true,
      status: 'PAID',
      message: 'Payment has already been verified and processed',
      paymentId: localPayment.id,
    };
  }

  // 3. Server-side signature verification
  const isValid = razorpayGateway.verifyOrderPaymentSignature({
    orderId: dto.razorpay_order_id,
    paymentId: dto.razorpay_payment_id,
    signature: dto.razorpay_signature,
  });

  if (!isValid) {
    throw AppError.badRequest('Invalid payment signature from payment gateway');
  }

  // 4. Fetch payment details from Razorpay to confirm capture
  const rzpPayment = await razorpayGateway.fetchRazorpayPayment(dto.razorpay_payment_id);
  if (rzpPayment.status !== 'captured' && rzpPayment.status !== 'authorized') {
    throw AppError.badRequest(`Payment status is not captured (current: ${rzpPayment.status})`);
  }

  // 5. Validate amount and currency
  const rzpAmount = Number(rzpPayment.amount ?? 0);
  const rzpCurrency = (rzpPayment.currency ?? '').toUpperCase();
  if (
    rzpAmount !== localPayment.amountMinor ||
    rzpCurrency !== localPayment.currency.toUpperCase()
  ) {
    await billingRepo.updatePayment(localPayment.id, {
      status: 'FAILED',
      failureCode: 'AMOUNT_MISMATCH',
      failureDescription: 'Payment amount or currency mismatch',
    });
    throw AppError.badRequest('Payment amount or currency does not match order');
  }

  // 5b. Capture authorized-only payments explicitly so funds never expire uncaptured
  if (rzpPayment.status === 'authorized') {
    await razorpayGateway.captureRazorpayPayment(
      dto.razorpay_payment_id,
      rzpAmount,
      rzpCurrency || localPayment.currency,
    );
  }

  // 6. Unified atomic activation function
  const result = await activatePaidOrder({
    paymentId: localPayment.id,
    providerPaymentId: dto.razorpay_payment_id,
    providerSignature: dto.razorpay_signature,
    paymentMethod: rzpPayment.method,
    actorUserId,
  });

  return {
    success: true,
    status: 'PAID',
    planKey: result.planKey,
    planName: result.planName,
    subscriptionId: result.subscriptionId,
    paymentId: result.paymentId,
  };
}

/**
 * Creates tenant subscription checkout.
 */
export async function createTenantSubscriptionCheckout(
  tenantId: string,
  dto: CheckoutSubscriptionDto,
) {
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant) throw AppError.notFound('Tenant not found');

  const plan = await billingRepo.findPlanByKey(dto.planKey);
  if (!plan) throw AppError.notFound(`Plan "${dto.planKey}" not found`);
  if (!plan.isActive)
    throw AppError.badRequest(`Plan "${dto.planKey}" is not available for purchase`);

  const keyId = env.RAZORPAY_KEY_ID;
  if (!keyId) {
    throw AppError.internal('Razorpay key ID is not configured on the server');
  }

  const isAnnual = dto.billingInterval === 'ANNUAL';
  const amountMinor = isAnnual ? plan.priceYearlyMinor : plan.priceMonthlyMinor;
  if (amountMinor <= 0) {
    throw AppError.badRequest('Free plans do not require a subscription checkout');
  }

  const mode = razorpayGateway.getRazorpayMode();
  const intervalKey = isAnnual ? 'yearly' : 'monthly';
  const existingPlanIds = plan.razorpayPlanIds ?? {};
  // Lazy plan creation: store mode-scoped razorpayPlanIds[mode][monthly|yearly] on local Plan and reuse
  let rzpPlanId = existingPlanIds[mode]?.[intervalKey];
  if (!rzpPlanId) {
    const createdPlan = await razorpayGateway.createRazorpayPlan({
      period: isAnnual ? 'yearly' : 'monthly',
      interval: 1,
      name: `${plan.name} (${isAnnual ? 'Annual' : 'Monthly'})`,
      amountMinor,
      currency: plan.currency || env.RAZORPAY_CURRENCY || 'INR',
      description: plan.description ?? undefined,
      notes: {
        mode,
        planKey: plan.key,
      },
    });
    rzpPlanId = createdPlan.id;
    await billingRepo.updatePlan(plan.id, {
      [isAnnual ? 'razorpayPlanIdYearly' : 'razorpayPlanIdMonthly']: rzpPlanId,
      razorpayPlanIds: {
        ...existingPlanIds,
        [mode]: {
          ...(existingPlanIds[mode] ?? {}),
          [intervalKey]: rzpPlanId,
        },
      },
    });
  }

  // Create recurring subscription in Razorpay
  const rzpSub = await razorpayGateway.createRazorpaySubscription({
    planId: rzpPlanId,
    totalCount: dto.totalCount,
    notes: {
      tenantId,
      tenantSlug: tenant.slug,
      planKey: plan.key,
      planId: plan.id,
      billingInterval: dto.billingInterval,
      mode,
    },
  });

  // Persist a local pending subscription/payment mapping (providerSubscriptionId -> tenantId)
  await billingRepo.createPayment({
    tenantId,
    provider: 'razorpay',
    mode,
    amountMinor,
    currency: plan.currency || env.RAZORPAY_CURRENCY || 'INR',
    status: 'CREATED',
    metadata: {
      providerSubscriptionId: rzpSub.id,
      planKey: plan.key,
      planId: plan.id,
      billingInterval: dto.billingInterval,
      mode,
    },
  });

  return {
    keyId,
    subscriptionId: rzpSub.id,
    planName: plan.name,
    amountMinor,
    currency: plan.currency,
  };
}

/**
 * Verifies tenant subscription payment.
 */
export async function verifyTenantSubscriptionPayment(
  tenantId: string,
  actorUserId: string,
  dto: VerifySubscriptionPaymentDto,
) {
  // 0. Fast idempotency check by providerPaymentId
  const existingPaidPayment = await billingRepo.findPaymentByPaymentId(dto.razorpay_payment_id);
  if (existingPaidPayment && existingPaidPayment.status === 'PAID') {
    const existingSub = existingPaidPayment.subscriptionId
      ? await billingRepo.findTenantSubscription(tenantId)
      : null;
    return {
      success: true,
      status: 'ACTIVE',
      paymentId: existingPaidPayment.id,
      subscriptionId: existingSub?.id ?? existingPaidPayment.subscriptionId ?? '',
      planKey:
        typeof existingPaidPayment.metadata === 'object' &&
        existingPaidPayment.metadata &&
        'planKey' in existingPaidPayment.metadata
          ? String((existingPaidPayment.metadata as Record<string, unknown>).planKey ?? '')
          : '',
      planName: '',
    };
  }

  // 1. Verify recurring subscription payment signature
  const isValid = razorpayGateway.verifySubscriptionPaymentSignature({
    subscriptionId: dto.razorpay_subscription_id,
    paymentId: dto.razorpay_payment_id,
    signature: dto.razorpay_signature,
  });

  if (!isValid) {
    throw AppError.badRequest('Invalid recurring subscription signature');
  }

  // 2. Fetch the subscription from Razorpay; require notes.tenantId === tenantId or local mapping
  const rzpSub = await razorpayGateway.fetchRazorpaySubscription(dto.razorpay_subscription_id);
  const subNotes = (rzpSub.notes ?? {}) as Record<string, string>;

  let isTenantAuthorized = subNotes.tenantId === tenantId;
  if (!isTenantAuthorized) {
    const localSub = await billingRepo.findSubscriptionByProviderId(dto.razorpay_subscription_id);
    if (localSub && localSub.tenantId === tenantId) {
      isTenantAuthorized = true;
    }
  }

  if (!isTenantAuthorized) {
    throw AppError.forbidden('Unauthorized subscription verification for this workspace');
  }

  // 3. Fetch payment; require status captured or authorized
  const rzpPayment = await razorpayGateway.fetchRazorpayPayment(dto.razorpay_payment_id);
  if (rzpPayment.status !== 'captured' && rzpPayment.status !== 'authorized') {
    throw AppError.badRequest(`Payment status is not captured (current: ${rzpPayment.status})`);
  }

  // Resolve plan from subscription notes
  const rawPlanKey = subNotes.planKey?.trim();
  if (!rawPlanKey && !subNotes.planId) {
    throw AppError.badRequest('Subscription metadata is missing plan information');
  }
  const targetPlanKey = rawPlanKey ? rawPlanKey.toUpperCase() : '';
  const plan =
    (targetPlanKey ? await billingRepo.findPlanByKey(targetPlanKey) : null) ??
    (subNotes.planId ? await billingRepo.findPlanById(subNotes.planId) : null);

  if (!plan) {
    throw AppError.notFound(`Plan "${targetPlanKey}" not found for subscription`);
  }

  const billingInterval = subNotes.billingInterval === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
  const isAnnual = billingInterval === 'ANNUAL';
  const expectedAmount = isAnnual ? plan.priceYearlyMinor : plan.priceMonthlyMinor;
  const rzpAmount = Number(rzpPayment.amount ?? 0);
  const rzpCurrency = (rzpPayment.currency ?? '').toUpperCase();

  // eMandate subscription authentication registers a 0-amount authorized mandate before the first debit.
  const isZeroAmountMandateAuth =
    rzpPayment.method === 'emandate' &&
    rzpAmount === 0 &&
    (rzpSub.status === 'active' || rzpSub.status === 'authenticated');

  if (
    (!isZeroAmountMandateAuth && rzpAmount !== expectedAmount) ||
    (rzpCurrency && rzpCurrency !== (plan.currency || 'INR').toUpperCase())
  ) {
    throw AppError.badRequest('Payment amount or currency does not match subscription plan');
  }

  if (rzpPayment.status === 'authorized' && rzpAmount > 0) {
    await razorpayGateway.captureRazorpayPayment(
      dto.razorpay_payment_id,
      rzpAmount,
      rzpCurrency || plan.currency || 'INR',
    );
  }

  const mode = razorpayGateway.getRazorpayMode();

  // 4. DB transaction with atomic updates & row lock idempotency
  const {
    sub,
    payment,
    invoice: generatedInvoice,
    fromPlanId,
    prevProviderSubId,
    alreadyProcessed,
  } = await db.transaction(async (tx) => {
    const [lockedExistingPayment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.providerPaymentId, dto.razorpay_payment_id))
      .for('update')
      .limit(1);

    if (lockedExistingPayment && lockedExistingPayment.status === 'PAID') {
      const [activeSubRow] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.tenantId, tenantId))
        .limit(1);
      return {
        sub: activeSubRow as Subscription,
        payment: lockedExistingPayment,
        invoice: null as typeof invoices.$inferSelect | null,
        fromPlanId: activeSubRow?.planId ?? null,
        prevProviderSubId: null as string | null,
        alreadyProcessed: true,
      };
    }

    // Set period from Razorpay subscription current_start/current_end (not a hardcoded 30 days)
    const currentPeriodStart = rzpSub.current_start
      ? new Date(rzpSub.current_start * 1000)
      : new Date();
    const currentPeriodEnd = rzpSub.current_end
      ? new Date(rzpSub.current_end * 1000)
      : isAnnual
        ? new Date(Date.now() + 365 * 86400000)
        : new Date(Date.now() + 30 * 86400000);

    const [existingSub] = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.tenantId, tenantId),
          sql`${subscriptions.status} IN ('TRIALING', 'ACTIVE', 'PAST_DUE')`,
        ),
      )
      .limit(1);

    const prevPlanId = existingSub?.planId ?? null;
    const oldProviderSubId =
      existingSub?.provider === 'razorpay' &&
      existingSub.providerSubscriptionId &&
      existingSub.providerSubscriptionId !== dto.razorpay_subscription_id
        ? existingSub.providerSubscriptionId
        : null;
    let activeSub: Subscription;

    if (existingSub) {
      const [updated] = await tx
        .update(subscriptions)
        .set({
          planId: plan.id,
          status: 'ACTIVE',
          provider: 'razorpay',
          mode,
          providerSubscriptionId: dto.razorpay_subscription_id,
          currentPeriodStart,
          currentPeriodEnd,
          billingInterval,
          cancelAtPeriodEnd: false,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, existingSub.id))
        .returning();
      if (!updated) {
        throw AppError.internal('Failed to update subscription record');
      }
      activeSub = updated;
    } else {
      const [created] = await tx
        .insert(subscriptions)
        .values({
          tenantId,
          planId: plan.id,
          status: 'ACTIVE',
          provider: 'razorpay',
          mode,
          providerSubscriptionId: dto.razorpay_subscription_id,
          currentPeriodStart,
          currentPeriodEnd,
          billingInterval,
        })
        .returning();
      if (!created) {
        throw AppError.internal('Failed to create subscription record');
      }
      activeSub = created;
    }

    // Reuse the initial CREATED payment row if present so no orphaned CREATED row remains
    const createdPaymentRow = await billingRepo.findCreatedPaymentByProviderSubscriptionId(
      dto.razorpay_subscription_id,
      tx,
    );

    let paidPayment: Payment;
    if (createdPaymentRow) {
      const updatedRow = await billingRepo.updatePayment(
        createdPaymentRow.id,
        {
          subscriptionId: activeSub.id,
          mode,
          providerPaymentId: dto.razorpay_payment_id,
          providerSignature: dto.razorpay_signature,
          amountMinor: rzpAmount,
          currency: rzpPayment.currency ?? plan.currency ?? 'INR',
          status: 'PAID',
          paymentMethod: rzpPayment.method,
          paidAt: new Date(),
          metadata: {
            providerSubscriptionId: dto.razorpay_subscription_id,
            planKey: plan.key,
            planId: plan.id,
            billingInterval,
            mode,
          },
        },
        tx,
      );
      paidPayment = updatedRow ?? createdPaymentRow;
    } else {
      paidPayment = await billingRepo.upsertPayment(
        {
          tenantId,
          subscriptionId: activeSub.id,
          provider: 'razorpay',
          mode,
          providerPaymentId: dto.razorpay_payment_id,
          providerSignature: dto.razorpay_signature,
          amountMinor: rzpAmount,
          currency: rzpPayment.currency ?? plan.currency ?? 'INR',
          status: 'PAID',
          paymentMethod: rzpPayment.method,
          paidAt: new Date(),
          metadata: {
            providerSubscriptionId: dto.razorpay_subscription_id,
            planKey: plan.key,
            planId: plan.id,
            billingInterval,
            mode,
          },
        },
        tx,
      );
    }

    // Auto-generate invoice with GST breakdown
    const gst = calculateGstBreakdown(rzpAmount, paidPayment.currency, false);
    const tenant = await tenantsRepo.findTenantById(tenantId);
    const generatedInv = await billingRepo.generateInvoiceNumber(new Date().getFullYear(), tx);
    const [invoice] = await tx
      .insert(invoices)
      .values({
        tenantId,
        subscriptionId: activeSub.id,
        planId: plan.id,
        invoiceNumber: generatedInv.invoiceNumber,
        invoiceYear: generatedInv.year,
        invoiceSeq: generatedInv.seq,
        amountCents: gst.subtotalMinor,
        taxCents: gst.taxMinor,
        totalCents: rzpAmount,
        subtotalMinor: gst.subtotalMinor,
        taxBreakdown: gst.taxBreakdown,
        customerSnapshot: {
          name: tenant?.name ?? 'Workspace',
          email: activeSub.billingEmail ?? (tenant?.slug ? `${tenant.slug}@example.com` : ''),
        },
        currency: paidPayment.currency,
        status: 'PAID',
        paidAt: new Date(),
        billingPeriodStart: currentPeriodStart,
        billingPeriodEnd: currentPeriodEnd,
        lineItems: [
          {
            description: `${plan.name} Plan (${isAnnual ? 'Annual' : 'Monthly'})`,
            quantity: 1,
            unitPriceCents: gst.subtotalMinor,
            totalCents: gst.subtotalMinor,
          },
        ],
        metadata: {
          providerPaymentId: dto.razorpay_payment_id,
          providerSubscriptionId: dto.razorpay_subscription_id,
        },
      })
      .returning();

    if (!invoice) {
      throw AppError.internal('Failed to generate invoice record');
    }

    // Log subscription event
    await tx.insert(subscriptionEvents).values({
      subscriptionId: activeSub.id,
      tenantId,
      type: 'PURCHASED',
      fromPlanId: prevPlanId,
      toPlanId: plan.id,
      actorType: 'USER',
      actorId: actorUserId,
      metadata: {
        subscriptionId: dto.razorpay_subscription_id,
        paymentId: dto.razorpay_payment_id,
        planKey: plan.key,
        billingInterval,
        invoiceId: invoice.id,
      },
    });

    return {
      sub: activeSub,
      payment: paidPayment,
      invoice,
      fromPlanId: prevPlanId,
      prevProviderSubId: oldProviderSubId,
      alreadyProcessed: false,
    };
  });

  if (alreadyProcessed) {
    return {
      success: true,
      status: 'ACTIVE',
      paymentId: payment.id,
      subscriptionId: sub?.id ?? '',
      planKey: plan.key,
      planName: plan.name,
    };
  }

  // Cancel previous Razorpay subscription if the tenant switched to a new recurring subscription
  if (prevProviderSubId) {
    await razorpayGateway
      .cancelRazorpaySubscription(prevProviderSubId, false)
      .catch((err: unknown) => {
        logger.warn(
          { err, prevProviderSubId, tenantId },
          'Failed to cancel previous Razorpay subscription after plan switch',
        );
      });
  }

  // Post-transaction notifications and cache sync
  if (generatedInvoice) {
    await queueInvoiceGeneratedEmail(generatedInvoice);
  }
  const oldPlan = fromPlanId ? await billingRepo.findPlanById(fromPlanId) : null;
  const oldPlanKey = oldPlan?.key ?? null;
  if (oldPlanKey !== plan.key) {
    await onPlanChanged(tenantId, oldPlanKey, plan.key);
  } else {
    await invalidateTenantBillingCache(tenantId);
  }

  emitToWorkspaceUser(tenantId, actorUserId, 'billing:subscription_activated', {
    subscriptionId: dto.razorpay_subscription_id,
    paymentId: dto.razorpay_payment_id,
  });

  return {
    success: true,
    status: 'ACTIVE',
    paymentId: payment.id,
    subscriptionId: sub.id,
    planKey: plan.key,
    planName: plan.name,
  };
}

/**
 * Returns safe public billing gateway configuration (never exposes secrets).
 */
export function getPublicBillingConfig() {
  return razorpayGateway.getPublicBillingConfig();
}

/**
 * Lists tenant payments.
 */
export async function listTenantPayments(tenantId: string, query?: ListPaymentsQueryDto) {
  return billingRepo.findPaymentsByTenantId(tenantId, query);
}

/**
 * Lists platform payments.
 */
export async function listPlatformPayments(query?: ListPlatformPaymentsQueryDto) {
  return billingRepo.listPaymentsForPlatform(query);
}

/**
 * Retrieves payment by id.
 */
export async function getPaymentById(id: string, tenantId?: string) {
  const payment = await billingRepo.findPaymentById(id);
  if (!payment) throw AppError.notFound('Payment not found');
  if (tenantId && payment.tenantId !== tenantId) {
    throw AppError.notFound('Payment not found');
  }
  return payment;
}

/**
 * Issues payment refund.
 */
export async function issuePaymentRefund(
  actorStaffId: string,
  paymentId: string,
  dto: IssueRefundDto,
  requestId?: string,
) {
  // 1. Transaction with FOR UPDATE lock on the payment record
  const { payment, localRefund, isFullRefund, refundAmount } = await db.transaction(async (tx) => {
    const [lockedPayment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .for('update')
      .limit(1);

    if (!lockedPayment) throw AppError.notFound('Payment not found');

    if (lockedPayment.status !== 'PAID' && lockedPayment.status !== 'PARTIALLY_REFUNDED') {
      throw AppError.badRequest(
        `Cannot refund a payment with status "${lockedPayment.status}". Only PAID or PARTIALLY_REFUNDED payments can be refunded.`,
      );
    }

    if (!lockedPayment.providerPaymentId) {
      throw AppError.badRequest('Payment does not have a gateway payment ID to refund');
    }

    // 2. Sum existing active/pending refunds for this payment
    const existingRefunds = await billingRepo.findRefundsByPaymentId(lockedPayment.id, tx);
    const existingRefundedSum = existingRefunds
      .filter((r) => ['INITIATED', 'PROCESSING', 'PROCESSED'].includes(r.status))
      .reduce((acc, r) => acc + r.amountMinor, 0);

    const remainingRefundable = lockedPayment.amountMinor - existingRefundedSum;
    const requestedAmount = dto.amountMinor ?? remainingRefundable;
    if (requestedAmount <= 0) throw AppError.badRequest('No positive refund amount available');
    if (requestedAmount > remainingRefundable) {
      throw AppError.badRequest(
        `Refund amount (${requestedAmount}) exceeds remaining refundable balance (${remainingRefundable})`,
      );
    }

    // 3. Create local refund row with status INITIATED first
    const createdRefund = await billingRepo.createRefund(
      {
        tenantId: lockedPayment.tenantId,
        paymentId: lockedPayment.id,
        provider: 'razorpay',
        amountMinor: requestedAmount,
        currency: lockedPayment.currency,
        status: 'INITIATED',
        reason: dto.reason,
        requestedBy: actorStaffId,
      },
      tx,
    );

    const willBeFullRefund = existingRefundedSum + requestedAmount >= lockedPayment.amountMinor;

    return {
      payment: lockedPayment,
      localRefund: createdRefund,
      isFullRefund: willBeFullRefund,
      refundAmount: requestedAmount,
    };
  });

  // 4. Call payment gateway outside the row lock
  const receipt = `rfnd_${localRefund.id.replace(/-/g, '').slice(0, 16)}`;
  let rzpRefund: { id: string; status: string };
  try {
    rzpRefund = await razorpayGateway.createRazorpayRefund({
      paymentId: payment.providerPaymentId!,
      amountMinor: refundAmount,
      receipt,
      notes: {
        reason: dto.reason,
        refundedBy: actorStaffId,
        paymentId: payment.id,
        localRefundId: localRefund.id,
      },
    });
  } catch (err: unknown) {
    // Gateway failed: mark local refund as FAILED and rethrow
    await billingRepo.failUnacknowledgedRefund(localRefund.id);
    throw err;
  }

  const updatedRefund = await reconcileRefund(payment.id, {
    localId: localRefund.id,
    providerId: rzpRefund.id,
    amountMinor: refundAmount,
    currency: payment.currency,
    requestedBy: actorStaffId,
    requestId,
    status:
      rzpRefund.status === 'processed'
        ? 'PROCESSED'
        : rzpRefund.status === 'failed'
          ? 'FAILED'
          : 'INITIATED',
  });

  // 8. Operator audit log for the refund
  await platformRepo.logPlatformAction({
    actorStaffId,
    action: 'payment.refunded',
    targetType: 'payment',
    targetId: payment.id,
    tenantId: payment.tenantId,
    metadata: {
      refundId: localRefund.id,
      amountMinor: refundAmount,
      reason: dto.reason,
      providerRefundId: rzpRefund.id,
      isFullRefund,
    },
    requestId,
  });

  return updatedRefund;
}
