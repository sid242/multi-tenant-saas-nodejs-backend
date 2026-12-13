import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import { users } from '../identity/users';
import { tenants } from '../tenancy/tenants';
import { notifications } from './notifications';

export const NOTIFICATION_DELIVERY_CHANNELS = ['EMAIL', 'PUSH'] as const;
export type NotificationDeliveryChannel = (typeof NOTIFICATION_DELIVERY_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_STATUSES = [
  'PENDING',
  'QUEUED',
  'PROCESSING',
  'ACCEPTED',
  'DELIVERED',
  'FAILED',
  'SKIPPED',
  'UNKNOWN',
] as const;
export type NotificationDeliveryStatus = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

// scope: primary
export const notificationDeliveries = pgTable(
  'NotificationDelivery',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    notificationId: uuid('notificationId')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'cascade' }),
    recipientUserId: uuid('recipientUserId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').$type<NotificationDeliveryChannel>().notNull(),
    status: text('status').$type<NotificationDeliveryStatus>().notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('nextAttemptAt'),
    claimToken: text('claimToken'),
    leaseExpiresAt: ts('leaseExpiresAt'),
    lastError: text('lastError'),
    providerReference: text('providerReference'),
    dispatchedAt: ts('dispatchedAt'),
    deliveredAt: ts('deliveredAt'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('NotificationDelivery_notificationId_channel_unique').on(
      table.notificationId,
      table.channel,
    ),
    index('NotificationDelivery_tenantId_recipientUserId_idx').on(
      table.tenantId,
      table.recipientUserId,
    ),
    index('NotificationDelivery_status_nextAttemptAt_idx').on(table.status, table.nextAttemptAt),
    index('NotificationDelivery_processing_leaseExpiresAt_idx')
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'PROCESSING'`),
    check('NotificationDelivery_channel_check', sql`${table.channel} IN ('EMAIL', 'PUSH')`),
    check(
      'NotificationDelivery_status_check',
      sql`${table.status} IN ('PENDING', 'QUEUED', 'PROCESSING', 'ACCEPTED', 'DELIVERED', 'FAILED', 'SKIPPED', 'UNKNOWN')`,
    ),
  ],
);

export type NotificationDeliveryRecord = typeof notificationDeliveries.$inferSelect;
export type NewNotificationDeliveryRecord = typeof notificationDeliveries.$inferInsert;
