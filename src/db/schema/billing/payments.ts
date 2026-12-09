import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import { tenants } from '../tenancy/tenants';
import { subscriptions } from './subscriptions';

/**
 * Payment records for tenant billing transactions.
 * Stores both one-time purchases and subscription renewal payments.
 * All amounts are stored in minor currency units (paise for INR, cents for USD).
 */
// scope: primary
export const payments = pgTable(
  'Payment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscriptionId').references(() => subscriptions.id, {
      onDelete: 'set null',
    }),
    provider: text('provider').notNull().default('razorpay'), // 'razorpay' | 'manual'
    mode: text('mode').notNull().default('test'), // 'test' | 'live'
    providerOrderId: text('providerOrderId'), // Razorpay Order ID (order_xxx)
    providerPaymentId: text('providerPaymentId'), // Razorpay Payment ID (pay_xxx)
    providerInvoiceId: text('providerInvoiceId'), // Razorpay Invoice ID (inv_xxx)
    providerSignature: text('providerSignature'), // Razorpay signature for verification audit
    amountMinor: integer('amountMinor').notNull(), // Amount in paise / cents
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('CREATED'),
    // 'CREATED' | 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'PAID' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED'
    paymentMethod: text('paymentMethod'), // 'card', 'upi', 'netbanking', 'wallet', etc.
    failureCode: text('failureCode'),
    failureDescription: text('failureDescription'),
    paidAt: ts('paidAt'),
    metadata: jsonb('metadata'), // Additional data (plan snapshot, billing identity, etc.)
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('Payment_providerOrderId_unique').on(table.providerOrderId),
    index('Payment_tenantId_idx').on(table.tenantId),
    index('Payment_subscriptionId_idx').on(table.subscriptionId),
    index('Payment_status_idx').on(table.status),
    uniqueIndex('Payment_providerPaymentId_unique').on(table.providerPaymentId),
    index('Payment_createdAt_idx').on(table.createdAt),
    check('Payment_provider_check', sql`${table.provider} IN ('razorpay', 'stripe', 'manual')`),
    check('Payment_mode_check', sql`${table.mode} IN ('test', 'live')`),
    check(
      'Payment_status_check',
      sql`${table.status} IN ('CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'PAID', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED')`,
    ),
  ],
);

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;

export const publicPayment = {
  id: payments.id,
  tenantId: payments.tenantId,
  subscriptionId: payments.subscriptionId,
  provider: payments.provider,
  mode: payments.mode,
  amountMinor: payments.amountMinor,
  currency: payments.currency,
  status: payments.status,
  paymentMethod: payments.paymentMethod,
  paidAt: payments.paidAt,
  createdAt: payments.createdAt,
};
