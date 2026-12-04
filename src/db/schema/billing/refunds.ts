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
import { platformStaff } from '../platform/platform-staff';
import { tenants } from '../tenancy/tenants';
import { payments } from './payments';

/**
 * Refund records for processed payment refunds.
 * All amounts are stored in minor currency units (paise for INR, cents for USD).
 */
// scope: primary
export const refunds = pgTable(
  'Refund',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    paymentId: uuid('paymentId')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    provider: text('provider').notNull().default('razorpay'),
    providerRefundId: text('providerRefundId'), // Razorpay Refund ID (rfnd_xxx)
    amountMinor: integer('amountMinor').notNull(), // Refund amount in paise / cents
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('INITIATED'),
    // 'INITIATED' | 'PROCESSING' | 'PROCESSED' | 'FAILED'
    reason: text('reason'),
    requestedBy: text('requestedBy').notNull(), // Staff ID who requested the refund
    requestedByStaffId: uuid('requestedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    processedAt: ts('processedAt'),
    metadata: jsonb('metadata'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('Refund_providerRefundId_unique').on(table.providerRefundId),
    index('Refund_tenantId_idx').on(table.tenantId),
    index('Refund_paymentId_idx').on(table.paymentId),
    index('Refund_status_idx').on(table.status),
    index('Refund_createdAt_idx').on(table.createdAt),
    check('Refund_provider_check', sql`${table.provider} IN ('razorpay', 'stripe', 'manual')`),
    check(
      'Refund_status_check',
      sql`${table.status} IN ('INITIATED', 'PROCESSING', 'PROCESSED', 'FAILED')`,
    ),
  ],
);

export type Refund = typeof refunds.$inferSelect;
export type NewRefund = typeof refunds.$inferInsert;
