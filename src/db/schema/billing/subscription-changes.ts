import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformStaff } from '../platform/platform-staff';
import { tenantMembers } from '../tenancy/tenant-members';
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
    requestedByMemberId: uuid('requestedByMemberId'),
    requestedByStaffId: uuid('requestedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    metadata: jsonb('metadata'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: 'SubscriptionChange_tenant_requester_fk',
      columns: [table.tenantId, table.requestedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    index('SubscriptionChange_tenantId_idx').on(table.tenantId),
    index('SubscriptionChange_subscriptionId_idx').on(table.subscriptionId),
    index('SubscriptionChange_status_idx').on(table.status),
    index('SubscriptionChange_createdAt_idx').on(table.createdAt),
    check(
      'SubscriptionChange_status_check',
      sql`${table.status} IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED')`,
    ),
  ],
);

export type SubscriptionChange = typeof subscriptionChanges.$inferSelect;
export type NewSubscriptionChange = typeof subscriptionChanges.$inferInsert;
