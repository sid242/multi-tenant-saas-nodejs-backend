import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { tenants } from '../tenancy/tenants';
import { plans } from './plans';
import { subscriptions } from './subscriptions';

/**
 * Tracks subscription plan change requests and their outcomes.
 * Records upgrade, downgrade, and cancellation operations.
 */
// scope: primary
export const subscriptionChanges = pgTable(
  'SubscriptionChange',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscriptionId')
      .notNull()
      .references(() => subscriptions.id, { onDelete: 'cascade' }),
    fromPlanId: uuid('fromPlanId').references(() => plans.id, { onDelete: 'set null' }),
    toPlanId: uuid('toPlanId').references(() => plans.id, { onDelete: 'set null' }),
    changeType: text('changeType').notNull(), // 'UPGRADE' | 'DOWNGRADE' | 'CANCELLATION' | 'RENEWAL'
    effectiveAt: ts('effectiveAt'),
    prorationAmountMinor: integer('prorationAmountMinor'), // Proration difference (if applicable)
    status: text('status').notNull().default('PENDING'),
    // 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
    requestedBy: text('requestedBy').notNull(), // User or Staff ID
    metadata: jsonb('metadata'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('SubscriptionChange_tenantId_idx').on(table.tenantId),
    index('SubscriptionChange_subscriptionId_idx').on(table.subscriptionId),
    index('SubscriptionChange_status_idx').on(table.status),
    index('SubscriptionChange_createdAt_idx').on(table.createdAt),
  ],
);

export type SubscriptionChange = typeof subscriptionChanges.$inferSelect;
export type NewSubscriptionChange = typeof subscriptionChanges.$inferInsert;
