import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';

import { closeDb, db } from '../src/config/db';
import { env } from '../src/config/env';
import { closeRedisClients } from '../src/config/redis';
import type { BillingWebhook, Payment, Refund } from '../src/db/schema';
import { AppError } from '../src/lib/errors';
import { billingRepo } from '../src/modules/billing/billing.repository';
import * as billingService from '../src/modules/billing/billing.service';
import { calculateGstBreakdown } from '../src/modules/billing/billing.tax';
import { razorpayGateway } from '../src/modules/billing/providers/razorpay';
import { getRazorpayClient } from '../src/modules/billing/providers/razorpay/razorpay.client';
import { cancelRazorpaySubscription } from '../src/modules/billing/providers/razorpay/razorpay.subscriptions';
import { tenantsRepo } from '../src/modules/tenants/tenants.repository';

(env as unknown as Record<string, string>).RAZORPAY_KEY_ID = 'rzp_test_key_step03';
(env as unknown as Record<string, string>).RAZORPAY_KEY_SECRET = 'rzp_test_secret_step03';

beforeEach(() => {
  mock.method(razorpayGateway, 'cancelRazorpaySubscription', async (id: string) => ({
    id,
    status: 'cancelled',
  }));
});
afterEach(() => mock.restoreAll());

after(async () => {
  await Promise.allSettled([closeRedisClients(), closeDb()]);
});

describe('Step 03: Razorpay Refunds, Resilience, and GST Hardening', () => {
  describe('GST Breakdown Calculator', () => {
    it('calculates intra-state 18% GST (9% CGST + 9% SGST) for INR tax-inclusive amount', () => {
      const amountMinor = 11800; // 118 INR
      const result = calculateGstBreakdown(amountMinor, 'INR', false);

      assert.equal(result.subtotalMinor, 10000); // 100 INR
      assert.equal(result.taxMinor, 1800); // 18 INR
      assert.equal(result.subtotalMinor + result.taxMinor, amountMinor);
      assert.equal(result.taxBreakdown.length, 2);

      const cgst = result.taxBreakdown[0];
      const sgst = result.taxBreakdown[1];
      assert.ok(cgst);
      assert.ok(sgst);
      assert.equal(cgst.name, 'CGST');
      assert.equal(cgst.amountMinor, 900);
      assert.equal(sgst.name, 'SGST');
      assert.equal(sgst.amountMinor, 900);
    });

    it('calculates inter-state 18% GST (18% IGST) for INR tax-inclusive amount', () => {
      const amountMinor = 11800;
      const result = calculateGstBreakdown(amountMinor, 'INR', true);

      assert.equal(result.subtotalMinor, 10000);
      assert.equal(result.taxMinor, 1800);
      assert.equal(result.subtotalMinor + result.taxMinor, amountMinor);
      assert.equal(result.taxBreakdown.length, 1);

      const igst = result.taxBreakdown[0];
      assert.ok(igst);
      assert.equal(igst.name, 'IGST');
      assert.equal(igst.ratePercent, 18);
      assert.equal(igst.amountMinor, 1800);
    });

    it('returns zero tax for non-INR currencies', () => {
      const amountMinor = 5000; // $50.00
      const result = calculateGstBreakdown(amountMinor, 'USD');

      assert.equal(result.subtotalMinor, 5000);
      assert.equal(result.taxMinor, 0);
      assert.equal(result.taxBreakdown.length, 0);
    });
  });

  it('prints aggregate tax on manual invoices and itemized tax exactly once', async (t) => {
    const breakdown: Array<{ name: string; ratePercent: number; amountMinor: number }> = [];
    t.mock.method(billingRepo, 'findInvoiceById', async () => ({
      tenantId: 'tenant',
      invoiceNumber: 'INV-1',
      status: 'OPEN',
      currency: 'INR',
      amountCents: 10000,
      taxCents: 1800,
      totalCents: 11800,
      taxBreakdown: breakdown,
    }));
    const manual = await billingService.renderTenantInvoiceReceiptHtml('tenant', 'invoice');
    assert.match(manual.html, /Tax<\/td>.*INR 18\.00/);
    assert.match(manual.html, /INR 118\.00/);
    breakdown.push({ name: 'GST', ratePercent: 18, amountMinor: 1800 });
    const itemized = await billingService.renderTenantInvoiceReceiptHtml('tenant', 'invoice');
    assert.match(itemized.html, /GST \(18%\)/);
    assert.equal(itemized.html.split('INR 18.00').length, 2);
  });

  describe('Subscription Cancellation Resilience', () => {
    it('treats "already cancelled" error from Razorpay as idempotent success', async (t) => {
      t.mock.method(getRazorpayClient().subscriptions, 'cancel', async () => {
        throw { statusCode: 400, error: { description: 'Subscription is already cancelled' } };
      });
      const result = await cancelRazorpaySubscription('sub_already_cancelled_test');
      assert.equal(result.id, 'sub_already_cancelled_test');
      assert.equal(result.status, 'cancelled');
    });
  });

  describe('Refund Hardening (issuePaymentRefund)', () => {
    it('rejects refund if payment status is not PAID or PARTIALLY_REFUNDED', async () => {
      const origTx = db.transaction;
      try {
        db.transaction = (async (cb: (tx: unknown) => Promise<unknown>) => {
          const fakeTx = {
            select: () => ({
              from: () => ({
                where: () => ({
                  for: () => ({
                    limit: async () => [
                      {
                        id: 'pay-001',
                        status: 'FAILED',
                        amountMinor: 5000,
                      },
                    ],
                  }),
                }),
              }),
            }),
          };
          return cb(fakeTx);
        }) as unknown as typeof db.transaction;

        await assert.rejects(
          async () => {
            await billingService.issuePaymentRefund('staff-1', 'pay-001', {
              reason: 'Customer requested',
            });
          },
          (err: unknown) => {
            return (
              err instanceof AppError &&
              err.status === 400 &&
              err.message.includes('Only PAID or PARTIALLY_REFUNDED payments can be refunded')
            );
          },
        );
      } finally {
        db.transaction = origTx;
      }
    });

    it('rejects refund if requested amount exceeds remaining refundable balance', async () => {
      const origTx = db.transaction;
      const origFindRefunds = billingRepo.findRefundsByPaymentId;
      try {
        db.transaction = (async (cb: (tx: unknown) => Promise<unknown>) => {
          const fakeTx = {
            select: () => ({
              from: () => ({
                where: () => ({
                  for: () => ({
                    limit: async () => [
                      {
                        id: 'pay-002',
                        status: 'PAID',
                        amountMinor: 10000,
                        providerPaymentId: 'pay_rzp_002',
                        tenantId: 'tenant-002',
                        currency: 'INR',
                      },
                    ],
                  }),
                }),
              }),
            }),
          };
          return cb(fakeTx);
        }) as unknown as typeof db.transaction;

        const fakeRefund = {
          id: 'rfnd-existing-1',
          tenantId: 'tenant-002',
          paymentId: 'pay-002',
          provider: 'razorpay',
          providerRefundId: 'rfnd_001',
          amountMinor: 6000,
          currency: 'INR',
          status: 'PROCESSED',
          reason: 'first refund',
          requestedBy: 'staff-1',
          processedAt: new Date(),
          metadata: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as unknown as Refund;

        billingRepo.findRefundsByPaymentId = (async () => [
          fakeRefund,
        ]) as unknown as typeof billingRepo.findRefundsByPaymentId;

        await assert.rejects(
          async () => {
            await billingService.issuePaymentRefund('staff-1', 'pay-002', {
              amountMinor: 5000, // 6000 + 5000 = 11000 > 10000
              reason: 'Excess refund test',
            });
          },
          (err: unknown) => {
            return (
              err instanceof AppError &&
              err.status === 400 &&
              err.message.includes('exceeds remaining refundable balance')
            );
          },
        );
      } finally {
        db.transaction = origTx;
        billingRepo.findRefundsByPaymentId = origFindRefunds;
      }
    });

    it('creates INITIATED refund row before the gateway, marks FAILED on gateway error, and rethrows 502', async () => {
      const origTx = db.transaction;
      const origFindRefunds = billingRepo.findRefundsByPaymentId;
      const origCreateRefund = billingRepo.createRefund;
      const origFail = billingRepo.failUnacknowledgedRefund;
      const origGatewayRefund = razorpayGateway.createRazorpayRefund;

      let createdStatus = '';
      let updatedStatus = '';

      try {
        db.transaction = (async (cb: (tx: unknown) => Promise<unknown>) => {
          const fakeTx = {
            select: () => ({
              from: () => ({
                where: () => ({
                  for: () => ({
                    limit: async () => [
                      {
                        id: 'pay-003',
                        status: 'PAID',
                        amountMinor: 10000,
                        providerPaymentId: 'pay_rzp_003',
                        tenantId: 'tenant-003',
                        currency: 'INR',
                      },
                    ],
                  }),
                }),
              }),
            }),
          };
          return cb(fakeTx);
        }) as unknown as typeof db.transaction;

        billingRepo.findRefundsByPaymentId =
          (async () => []) as unknown as typeof billingRepo.findRefundsByPaymentId;

        billingRepo.createRefund = (async (data: {
          status?: string;
          tenantId: string;
          paymentId: string;
          amountMinor: number;
          requestedBy: string;
          provider?: string;
          providerRefundId?: string | null;
          currency?: string;
          reason?: string | null;
          processedAt?: Date | null;
        }) => {
          createdStatus = data.status ?? 'PENDING';
          return {
            id: 'rfnd-pending-003',
            tenantId: data.tenantId,
            paymentId: data.paymentId,
            provider: data.provider ?? 'razorpay',
            providerRefundId: data.providerRefundId ?? null,
            amountMinor: data.amountMinor,
            currency: data.currency ?? 'INR',
            status: data.status ?? 'PENDING',
            reason: data.reason ?? null,
            requestedBy: data.requestedBy,
            processedAt: data.processedAt ?? null,
            metadata: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          } as unknown as Refund;
        }) as unknown as typeof billingRepo.createRefund;

        billingRepo.failUnacknowledgedRefund = async (id) => {
          assert.equal(id, 'rfnd-pending-003');
          updatedStatus = 'FAILED';
        };

        razorpayGateway.createRazorpayRefund = async () => {
          throw new AppError(502, 'Payment gateway error', 'GATEWAY_ERROR');
        };

        await assert.rejects(
          async () => {
            await billingService.issuePaymentRefund('staff-1', 'pay-003', {
              amountMinor: 5000,
              reason: 'Gateway fail test',
            });
          },
          (err: unknown) => {
            return err instanceof AppError && err.status === 502;
          },
        );

        // Refund status is constrained to INITIATED/PROCESSING/PROCESSED/FAILED in PostgreSQL.
        assert.equal(createdStatus, 'INITIATED');
        assert.equal(updatedStatus, 'FAILED');
      } finally {
        db.transaction = origTx;
        billingRepo.findRefundsByPaymentId = origFindRefunds;
        billingRepo.createRefund = origCreateRefund;
        billingRepo.failUnacknowledgedRefund = origFail;
        razorpayGateway.createRazorpayRefund = origGatewayRefund;
      }
    });

    for (const finalStatus of ['processed', 'failed'] as const) {
      it(`reconciles pending full refund followed by ${finalStatus} and replay`, async (t) => {
        const payment = {
          id: 'payment',
          tenantId: 'tenant',
          providerPaymentId: 'gateway-payment',
          amountMinor: 10000,
          currency: 'INR',
          status: 'PAID',
        };
        const rows: Refund[] = [
          { id: 'earlier', status: 'PROCESSED', amountMinor: 4000 } as Refund,
        ];
        payment.status = 'PARTIALLY_REFUNDED';
        const tx = {
          select: () => ({
            from: () => ({ where: () => ({ for: () => ({ limit: async () => [payment] }) }) }),
          }),
        };
        t.mock.method(db, 'transaction', async (fn: (executor: typeof tx) => Promise<unknown>) =>
          fn(tx),
        );
        t.mock.method(billingRepo, 'findRefundsByPaymentId', async () => rows);
        t.mock.method(billingRepo, 'createRefund', async (input: Partial<Refund>) => {
          const row = { ...input, id: 'local-refund' } as Refund;
          rows.push(row);
          return row;
        });
        t.mock.method(billingRepo, 'updateRefund', async (id: string, patch: Partial<Refund>) => {
          const row = rows.find((r) => r.id === id);
          assert.ok(row);
          return Object.assign(row, patch);
        });
        t.mock.method(razorpayGateway, 'createRazorpayRefund', async () => ({
          id: 'provider-refund',
          status: 'pending',
        }));
        t.mock.method(billingRepo, 'updatePayment', async (_id: string, patch: Partial<Payment>) =>
          Object.assign(payment, patch),
        );
        t.mock.method(billingRepo, 'findPaymentByPaymentId', async () => payment);
        t.mock.method(billingRepo, 'findTenantSubscription', async () => ({
          id: 'subscription',
          planId: 'pro',
          provider: 'razorpay',
          providerSubscriptionId: 'gateway-sub',
        }));
        t.mock.method(billingRepo, 'findPlanByKey', async () => ({ id: 'free', key: 'FREE' }));
        t.mock.method(billingRepo, 'findPlanById', async () => ({ key: 'PRO' }));
        const downgrade = t.mock.method(billingRepo, 'updateSubscription', async () => null);
        t.mock.method(tenantsRepo, 'updateTenant', async () => null);
        const handoff = t.mock.method(billingRepo, 'recordRefundDowngrade', async () => {});
        t.mock.method(billingRepo, 'recordWebhookReceived', async () => ({ id: 'webhook' }));
        t.mock.method(billingRepo, 'updateBillingWebhookStatus', async () => null);
        const pending = await billingService.issuePaymentRefund('staff', payment.id, {
          reason: 'User request',
        });
        assert.equal(pending.status, 'INITIATED');
        assert.equal(pending.amountMinor, 6000);
        assert.equal(payment.status, 'PARTIALLY_REFUNDED');
        assert.equal(downgrade.mock.callCount(), 0);
        for (const eventId of ['first', 'replay']) {
          await billingService.processBillingWebhook({
            provider: 'razorpay',
            eventId,
            eventType: `refund.${finalStatus}`,
            payload: {
              payload: {
                refund: {
                  entity: {
                    id: 'provider-refund',
                    payment_id: payment.providerPaymentId,
                    amount: 6000,
                    currency: 'INR',
                  },
                },
              },
            },
          });
        }
        const processed = finalStatus === 'processed';
        assert.equal(rows.length, 2);
        assert.equal(rows[1]?.status, processed ? 'PROCESSED' : 'FAILED');
        assert.equal(payment.status, processed ? 'REFUNDED' : 'PARTIALLY_REFUNDED');
        assert.equal(downgrade.mock.callCount(), processed ? 1 : 0);
        assert.equal(handoff.mock.callCount(), processed ? 1 : 0);
      });
    }
  });

  describe('Webhook Handlers for Refund & Payment Lifecycle', () => {
    it('handles payment.authorized by updating CREATED payment to AUTHORIZED', async () => {
      const origRecordWebhook = billingRepo.recordWebhookReceived;
      const origFindPayment = billingRepo.findPaymentByOrderId;
      const origUpdatePayment = billingRepo.updatePayment;
      const origUpdateWebhook = billingRepo.updateBillingWebhookStatus;

      let updatedStatus = '';

      try {
        billingRepo.recordWebhookReceived = (async () => ({
          status: 'RECEIVED' as const,
          record: {
            id: 'wh-001',
            provider: 'razorpay',
            eventId: 'evt_auth_123',
            eventType: 'payment.authorized',
            payload: {},
            status: 'RECEIVED',
            errorMessage: null,
            processedAt: null,
            createdAt: new Date(),
          } as unknown as BillingWebhook,
        })) as unknown as typeof billingRepo.recordWebhookReceived;

        billingRepo.updateBillingWebhookStatus = (async () =>
          null) as unknown as typeof billingRepo.updateBillingWebhookStatus;

        const fakePayment = {
          id: 'pay-auth-001',
          tenantId: 'tenant-auth-001',
          subscriptionId: null,
          provider: 'razorpay',
          providerPaymentId: null,
          providerOrderId: 'order_123',
          providerSignature: null,
          providerInvoiceId: null,
          amountMinor: 5000,
          currency: 'INR',
          status: 'CREATED',
          paymentMethod: null,
          failureCode: null,
          failureDescription: null,
          refundedAmountMinor: 0,
          receiptNumber: null,
          paidAt: null,
          metadata: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as unknown as Payment;

        billingRepo.findPaymentByOrderId = (async () =>
          fakePayment) as unknown as typeof billingRepo.findPaymentByOrderId;

        billingRepo.updatePayment = (async (_id: string, data: { status?: string }) => {
          updatedStatus = data.status ?? '';
          return null;
        }) as unknown as typeof billingRepo.updatePayment;

        const result = await billingService.processBillingWebhook({
          provider: 'razorpay',
          eventId: 'evt_auth_123',
          eventType: 'payment.authorized',
          payload: {
            entity: 'event',
            account_id: 'acc_123',
            event: 'payment.authorized',
            contains: ['payment'],
            payload: {
              payment: {
                entity: {
                  id: 'pay_auth_rzp_123',
                  order_id: 'order_123',
                  amount: 5000,
                  currency: 'INR',
                  status: 'authorized',
                  method: 'upi',
                },
              },
            },
            created_at: Math.floor(Date.now() / 1000),
          },
        });

        assert.equal(result.status, 'PROCESSED');
        assert.equal(updatedStatus, 'AUTHORIZED');
      } finally {
        billingRepo.recordWebhookReceived = origRecordWebhook;
        billingRepo.findPaymentByOrderId = origFindPayment;
        billingRepo.updatePayment = origUpdatePayment;
        billingRepo.updateBillingWebhookStatus = origUpdateWebhook;
      }
    });
  });
});
