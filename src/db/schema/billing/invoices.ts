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

import { ts } from '../_columns';
import { tenants } from '../tenancy/tenants';
import { plans } from './plans';
import { subscriptions } from './subscriptions';

// scope: primary
export const invoices = pgTable(
  'Invoice',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscriptionId').references(() => subscriptions.id, {
      onDelete: 'set null',
    }),
    planId: uuid('planId').references(() => plans.id, { onDelete: 'set null' }),
    invoiceNumber: text('invoiceNumber').notNull(),
    status: text('status').notNull().default('DRAFT'), // 'DRAFT' | 'OPEN' | 'PAID' | 'VOID' | 'UNCOLLECTABLE'
    amountCents: integer('amountCents').notNull().default(0),
    taxCents: integer('taxCents').notNull().default(0),
    totalCents: integer('totalCents').notNull().default(0),
    subtotalMinor: integer('subtotalMinor').notNull().default(0),
    discountMinor: integer('discountMinor').notNull().default(0),
    taxBreakdown: jsonb('taxBreakdown')
      .$type<Array<{ name: string; ratePercent: number; amountMinor: number }>>()
      .default([]),
    customerSnapshot: jsonb('customerSnapshot').$type<{
      name: string;
      email: string;
      address?: string;
      taxId?: string;
    }>(),
    creditedMinor: integer('creditedMinor').notNull().default(0),
    attemptCount: integer('attemptCount').notNull().default(0),
    nextAttemptAt: ts('nextAttemptAt'),
    invoiceYear: integer('invoiceYear'),
    invoiceSeq: integer('invoiceSeq'),
    currency: text('currency').notNull().default('USD'),
    lineItems: jsonb('lineItems')
      .$type<
        Array<{
          description: string;
          quantity: number;
          unitPriceCents: number;
          totalCents: number;
        }>
      >()
      .default([]),
    billingPeriodStart: ts('billingPeriodStart'),
    billingPeriodEnd: ts('billingPeriodEnd'),
    dueDate: ts('dueDate'),
    paidAt: ts('paidAt'),
    pdfUrl: text('pdfUrl'),
    providerInvoiceId: text('providerInvoiceId'),
    metadata: jsonb('metadata'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('Invoice_invoiceNumber_unique').on(table.invoiceNumber),
    index('Invoice_year_seq_idx').on(table.invoiceYear, table.invoiceSeq),
    index('Invoice_tenantId_idx').on(table.tenantId),
    index('Invoice_subscriptionId_idx').on(table.subscriptionId),
    index('Invoice_planId_idx').on(table.planId),
    index('Invoice_status_idx').on(table.status),
    index('Invoice_createdAt_idx').on(table.createdAt),
    check(
      'Invoice_status_check',
      sql`${table.status} IN ('DRAFT', 'OPEN', 'PAID', 'VOID', 'UNCOLLECTABLE')`,
    ),
  ],
);

export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;

export const publicInvoice = {
  id: invoices.id,
  tenantId: invoices.tenantId,
  subscriptionId: invoices.subscriptionId,
  planId: invoices.planId,
  invoiceNumber: invoices.invoiceNumber,
  status: invoices.status,
  amountCents: invoices.amountCents,
  taxCents: invoices.taxCents,
  totalCents: invoices.totalCents,
  subtotalMinor: invoices.subtotalMinor,
  discountMinor: invoices.discountMinor,
  taxBreakdown: invoices.taxBreakdown,
  customerSnapshot: invoices.customerSnapshot,
  creditedMinor: invoices.creditedMinor,
  attemptCount: invoices.attemptCount,
  nextAttemptAt: invoices.nextAttemptAt,
  invoiceYear: invoices.invoiceYear,
  invoiceSeq: invoices.invoiceSeq,
  currency: invoices.currency,
  lineItems: invoices.lineItems,
  billingPeriodStart: invoices.billingPeriodStart,
  billingPeriodEnd: invoices.billingPeriodEnd,
  dueDate: invoices.dueDate,
  paidAt: invoices.paidAt,
  pdfUrl: invoices.pdfUrl,
  createdAt: invoices.createdAt,
};
