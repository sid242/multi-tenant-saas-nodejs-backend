import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';

import { db, type Database, type DbExecutor } from '@/config/db';
import {
  notificationDeliveries,
  notificationPreferences,
  notifications,
  pushSubscriptions,
  type NewNotificationDeliveryRecord,
  type NewNotificationPreferenceRecord,
  type NewNotificationRecord,
  type NotificationDeliveryChannel,
  type NotificationDeliveryRecord,
  type NotificationDeliveryStatus,
  type NotificationPreferenceRecord,
  type NotificationRecord,
  type PushSubscriptionRecord,
} from '@/db/schema/index';

import type {
  ListNotificationsQueryDto,
  NotificationCategory,
  NotificationPreferenceItemDto,
} from './notifications.dto';
import type { PushActor, PushDevice } from './push/push.types';

export interface PaginatedNotificationsResult {
  items: NotificationRecord[];
  nextCursor?: string;
  totalUnread: number;
}

/**
 * Finds many.
 */
export async function findMany(
  userId: string,
  query: ListNotificationsQueryDto,
  tenantId?: string | null,
): Promise<PaginatedNotificationsResult> {
  const conditions = [eq(notifications.recipientUserId, userId)];

  if (tenantId) {
    conditions.push(or(eq(notifications.tenantId, tenantId), isNull(notifications.tenantId))!);
  }

  if (query.status === 'unread' || query.unread) {
    conditions.push(isNull(notifications.readAt));
  }

  if (query.category) {
    conditions.push(eq(notifications.category, query.category));
  }

  if (query.type) {
    conditions.push(eq(notifications.type, query.type));
  }

  if (query.status === 'archived') {
    conditions.push(isNotNull(notifications.archivedAt));
  } else if (query.status || !query.includeArchived) {
    conditions.push(isNull(notifications.archivedAt));
  }

  // Parse cursor if present: format "ISO_DATE|UUID"
  if (query.cursor) {
    try {
      const decoded = Buffer.from(query.cursor, 'base64').toString('utf-8');
      const [cursorDateIso, cursorId] = decoded.split('|');
      if (cursorDateIso && cursorId) {
        const cursorDate = new Date(cursorDateIso);
        conditions.push(
          or(
            lt(notifications.createdAt, cursorDate),
            and(eq(notifications.createdAt, cursorDate), lt(notifications.id, cursorId)),
          )!,
        );
      }
    } catch {
      /* ignore invalid cursor */
    }
  }

  const limit = query.limit ?? 20;

  const rows = await db
    .select()
    .from(notifications)
    .where(and(...conditions))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  let nextCursor: string | undefined;
  if (hasMore && items.length > 0) {
    const lastItem = items[items.length - 1];
    if (lastItem) {
      const rawCursor = `${lastItem.createdAt.toISOString()}|${lastItem.id}`;
      nextCursor = Buffer.from(rawCursor).toString('base64');
    }
  }

  const totalUnread = await countUnread(userId, tenantId);

  return { items, nextCursor, totalUnread };
}

/**
 * Counts unread.
 */
export async function countUnread(userId: string, tenantId?: string | null): Promise<number> {
  const conditions = [
    eq(notifications.recipientUserId, userId),
    isNull(notifications.readAt),
    isNull(notifications.archivedAt),
  ];

  if (tenantId) {
    conditions.push(or(eq(notifications.tenantId, tenantId), isNull(notifications.tenantId))!);
  }

  const [res] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(...conditions));

  return res?.count ?? 0;
}

/**
 * Finds by id.
 */
export async function findById(
  id: string,
  userId: string,
): Promise<NotificationRecord | undefined> {
  const [record] = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.recipientUserId, userId)));
  return record;
}

/**
 * Handles mark as read.
 */
export async function markAsRead(
  id: string,
  userId: string,
): Promise<NotificationRecord | undefined> {
  const [updated] = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.id, id),
        eq(notifications.recipientUserId, userId),
        isNull(notifications.readAt),
      ),
    )
    .returning();

  if (!updated) {
    return findById(id, userId);
  }
  return updated;
}

/**
 * Handles mark all as read.
 */
export async function markAllAsRead(
  userId: string,
  options?: { category?: NotificationCategory; tenantId?: string },
): Promise<number> {
  const conditions = [eq(notifications.recipientUserId, userId), isNull(notifications.readAt)];

  if (options?.category) {
    conditions.push(eq(notifications.category, options.category));
  }

  if (options?.tenantId) {
    conditions.push(
      or(eq(notifications.tenantId, options.tenantId), isNull(notifications.tenantId))!,
    );
  }

  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(...conditions))
    .returning({ id: notifications.id });

  return updated.length;
}

/**
 * Handles archive.
 */
export async function archive(id: string, userId: string): Promise<NotificationRecord | undefined> {
  const [updated] = await db
    .update(notifications)
    .set({ archivedAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.recipientUserId, userId)))
    .returning();
  return updated;
}

/**
 * Deletes notification.
 */
export async function deleteNotification(id: string, userId: string): Promise<boolean> {
  const deleted = await db
    .delete(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.recipientUserId, userId)))
    .returning({ id: notifications.id });
  return deleted.length > 0;
}

/**
 * Creates notification.
 */
export async function createNotification(
  data: NewNotificationRecord,
  executor: DbExecutor = db,
): Promise<NotificationRecord | undefined> {
  if (data.dedupeKey) {
    const [inserted] = await executor
      .insert(notifications)
      .values(data)
      .onConflictDoNothing({
        target: [notifications.recipientUserId, notifications.dedupeKey],
        where: sql`${notifications.dedupeKey} IS NOT NULL`,
      })
      .returning();
    return inserted;
  }

  const [inserted] = await executor.insert(notifications).values(data).returning();
  return inserted;
}

/**
 * Atomically creates a notification or resolves a dedupe conflict to the existing
 * authorized notification for the same recipient and tenant scope.
 */
export async function createOrGetNotification(
  data: NewNotificationRecord,
  executor: DbExecutor = db,
): Promise<{ notification: NotificationRecord; created: boolean } | null> {
  const inserted = await createNotification(data, executor);
  if (inserted) {
    return { notification: inserted, created: true };
  }

  if (!data.dedupeKey) {
    return null;
  }

  const tenantCondition = data.tenantId
    ? eq(notifications.tenantId, data.tenantId)
    : isNull(notifications.tenantId);

  const [existing] = await executor
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientUserId, data.recipientUserId),
        eq(notifications.dedupeKey, data.dedupeKey),
        tenantCondition,
      ),
    )
    .limit(1);

  return existing ? { notification: existing, created: false } : null;
}

/**
 * Inserts missing channel delivery intents for a notification, ignoring conflicts.
 */
export async function createNotificationDeliveries(
  records: NewNotificationDeliveryRecord[],
  executor: DbExecutor = db,
): Promise<NotificationDeliveryRecord[]> {
  if (records.length === 0) return [];
  return executor
    .insert(notificationDeliveries)
    .values(records)
    .onConflictDoNothing({
      target: [notificationDeliveries.notificationId, notificationDeliveries.channel],
    })
    .returning();
}

/**
 * Lists all channel delivery intents for a notification.
 */
export async function listNotificationDeliveries(
  notificationId: string,
  executor: DbExecutor = db,
): Promise<NotificationDeliveryRecord[]> {
  return executor
    .select()
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.notificationId, notificationId));
}

/**
 * Finds a single notification delivery intent by ID.
 */
export async function findNotificationDeliveryById(
  deliveryId: string,
  executor: DbExecutor = db,
): Promise<NotificationDeliveryRecord | undefined> {
  const [row] = await executor
    .select()
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.id, deliveryId))
    .limit(1);
  return row;
}

/**
 * Marks a PENDING delivery intent as QUEUED after durable queue handoff.
 */
export async function markNotificationDeliveryQueued(
  deliveryId: string,
  executor: DbExecutor = db,
): Promise<NotificationDeliveryRecord | null> {
  const [updated] = await executor
    .update(notificationDeliveries)
    .set({
      status: 'QUEUED',
      updatedAt: new Date(),
    })
    .where(
      and(eq(notificationDeliveries.id, deliveryId), eq(notificationDeliveries.status, 'PENDING')),
    )
    .returning();
  return updated ?? null;
}

/**
 * Atomically claims a notification delivery intent for execution with a fenced claim token.
 */
export async function claimNotificationDelivery(
  deliveryId: string,
  channel: NotificationDeliveryChannel,
  options: { leaseMs?: number; maxAttempts?: number; now?: Date } = {},
  executor: Database = db,
): Promise<NotificationDeliveryRecord | null> {
  const now = options.now ?? new Date();
  const leaseMs = options.leaseMs ?? 60_000;
  const maxAttempts = options.maxAttempts ?? 5;

  return executor.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(notificationDeliveries)
      .where(
        and(eq(notificationDeliveries.id, deliveryId), eq(notificationDeliveries.channel, channel)),
      )
      .limit(1)
      .for('update', { skipLocked: true });

    if (!row) return null;

    if (
      row.status === 'DELIVERED' ||
      row.status === 'ACCEPTED' ||
      row.status === 'SKIPPED' ||
      row.status === 'FAILED'
    ) {
      return null;
    }

    if (row.status === 'PROCESSING' && row.leaseExpiresAt && row.leaseExpiresAt > now) {
      return null;
    }

    if (row.attempts >= maxAttempts) {
      await tx
        .update(notificationDeliveries)
        .set({
          status: 'FAILED',
          claimToken: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          lastError: 'Notification delivery max attempts exceeded',
          updatedAt: now,
        })
        .where(eq(notificationDeliveries.id, row.id));
      return null;
    }

    if (row.nextAttemptAt && row.nextAttemptAt > now && row.status !== 'QUEUED') {
      return null;
    }

    const claimToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const [claimed] = await tx
      .update(notificationDeliveries)
      .set({
        status: 'PROCESSING',
        attempts: sql`${notificationDeliveries.attempts} + 1`,
        claimToken,
        leaseExpiresAt,
        nextAttemptAt: null,
        updatedAt: now,
      })
      .where(eq(notificationDeliveries.id, row.id))
      .returning();

    return claimed ?? null;
  });
}

/**
 * Updates a claimed notification delivery intent using fenced CAS on claimToken.
 */
export async function completeNotificationDelivery(
  deliveryId: string,
  claimToken: string,
  update: {
    status: NotificationDeliveryStatus;
    providerReference?: string | null;
    lastError?: string | null;
    nextAttemptAt?: Date | null;
    dispatchedAt?: Date | null;
    deliveredAt?: Date | null;
  },
  executor: DbExecutor = db,
): Promise<NotificationDeliveryRecord | null> {
  const [updated] = await executor
    .update(notificationDeliveries)
    .set({
      status: update.status,
      providerReference:
        update.providerReference !== undefined ? update.providerReference : undefined,
      lastError: update.lastError !== undefined ? update.lastError : undefined,
      nextAttemptAt: update.nextAttemptAt !== undefined ? update.nextAttemptAt : null,
      dispatchedAt: update.dispatchedAt !== undefined ? update.dispatchedAt : undefined,
      deliveredAt: update.deliveredAt !== undefined ? update.deliveredAt : undefined,
      claimToken: null,
      leaseExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(notificationDeliveries.id, deliveryId),
        eq(notificationDeliveries.status, 'PROCESSING'),
        eq(notificationDeliveries.claimToken, claimToken),
      ),
    )
    .returning();
  return updated ?? null;
}

/**
 * Creates many notifications.
 */
export async function createManyNotifications(
  records: NewNotificationRecord[],
): Promise<NotificationRecord[]> {
  if (records.length === 0) return [];
  return db.insert(notifications).values(records).returning();
}

// Notification Preferences
/**
 * Retrieves preferences.
 */
export async function getPreferences(
  userId: string,
  tenantId?: string | null,
): Promise<NotificationPreferenceRecord[]> {
  const conditions = [eq(notificationPreferences.userId, userId)];
  if (tenantId) {
    conditions.push(eq(notificationPreferences.tenantId, tenantId));
  } else {
    conditions.push(isNull(notificationPreferences.tenantId));
  }

  return db
    .select()
    .from(notificationPreferences)
    .where(and(...conditions));
}

/**
 * Upserts preferences.
 */
export async function upsertPreferences(
  userId: string,
  items: NotificationPreferenceItemDto[],
  tenantId?: string | null,
): Promise<NotificationPreferenceRecord[]> {
  const results: NotificationPreferenceRecord[] = [];

  for (const item of items) {
    const payload: NewNotificationPreferenceRecord = {
      userId,
      tenantId: tenantId ?? null,
      category: item.category,
      channelInApp: item.channelInApp ?? true,
      channelEmail: item.channelEmail ?? true,
      channelPush: item.channelPush ?? false,
      digest: item.digest ?? 'NONE',
      quietHoursStart: item.quietHoursStart ?? null,
      quietHoursEnd: item.quietHoursEnd ?? null,
      timezone: item.timezone ?? 'UTC',
      updatedAt: new Date(),
    };

    const [upserted] = await db
      .insert(notificationPreferences)
      .values(payload)
      .onConflictDoUpdate({
        target: [
          notificationPreferences.userId,
          notificationPreferences.tenantId,
          notificationPreferences.category,
        ],
        set: {
          channelInApp: payload.channelInApp,
          channelEmail: payload.channelEmail,
          channelPush: payload.channelPush,
          digest: payload.digest,
          quietHoursStart: payload.quietHoursStart,
          quietHoursEnd: payload.quietHoursEnd,
          timezone: payload.timezone,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (upserted) {
      results.push(upserted);
    }
  }

  return results;
}

// Push Subscriptions & Multi-Channel Devices
const MAX_DEVICES_PER_ACTOR = 10;

function actorWhere(actor: PushActor) {
  return actor.actorType === 'STAFF'
    ? eq(pushSubscriptions.staffId, actor.actorId)
    : eq(pushSubscriptions.userId, actor.actorId);
}

function toPushDevice(row: PushSubscriptionRecord): PushDevice {
  return {
    id: row.id,
    actorType: row.staffId ? 'STAFF' : 'USER',
    actorId: (row.staffId ?? row.userId)!,
    channel: row.channel,
    platform: row.platform,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    token: row.token,
    failureCount: row.failureCount,
  };
}

/**
 * Upserts push subscription.
 */
export async function upsertPushSubscription(
  actor: PushActor,
  input: {
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string;
    platform?: string;
    appVersion?: string;
  },
): Promise<PushSubscriptionRecord> {
  const now = new Date();
  const ownerValues =
    actor.actorType === 'STAFF'
      ? { userId: null, staffId: actor.actorId }
      : { userId: actor.actorId, staffId: null };

  return db.transaction(async (tx) => {
    const [sub] = await tx
      .insert(pushSubscriptions)
      .values({
        ...ownerValues,
        channel: 'webpush',
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        platform: input.platform ?? 'web',
        appVersion: input.appVersion ?? null,
        userAgent: input.userAgent ?? null,
        failureCount: 0,
        disabledAt: null,
        lastUsedAt: now,
      })
      .onConflictDoUpdate({
        target: [pushSubscriptions.endpoint],
        targetWhere: sql`"endpoint" IS NOT NULL`,
        set: {
          ...ownerValues,
          channel: 'webpush',
          p256dh: input.p256dh,
          auth: input.auth,
          platform: input.platform ?? 'web',
          appVersion: input.appVersion ?? null,
          userAgent: input.userAgent ?? null,
          failureCount: 0,
          disabledAt: null,
          lastUsedAt: now,
        },
      })
      .returning();

    if (!sub) {
      throw new Error('Failed to upsert push subscription');
    }

    // Enforce bounded device list per actor (drop oldest beyond MAX_DEVICES_PER_ACTOR)
    const ownedRows = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(actorWhere(actor))
      .orderBy(desc(pushSubscriptions.lastUsedAt), desc(pushSubscriptions.createdAt));

    if (ownedRows.length > MAX_DEVICES_PER_ACTOR) {
      const idsToDrop = ownedRows.slice(MAX_DEVICES_PER_ACTOR).map((r) => r.id);
      await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, idsToDrop));
    }

    return sub;
  });
}

/**
 * Deletes push subscription.
 */
export async function deletePushSubscription(actor: PushActor, endpoint: string): Promise<boolean> {
  const res = await db
    .delete(pushSubscriptions)
    .where(and(actorWhere(actor), eq(pushSubscriptions.endpoint, endpoint)))
    .returning({ id: pushSubscriptions.id });
  return res.length > 0;
}

/**
 * Deletes push subscription by id.
 */
export async function deletePushSubscriptionById(actor: PushActor, id: string): Promise<boolean> {
  const res = await db
    .delete(pushSubscriptions)
    .where(and(actorWhere(actor), eq(pushSubscriptions.id, id)))
    .returning({ id: pushSubscriptions.id });
  return res.length > 0;
}

/**
 * Deletes push device row by id.
 */
export async function deletePushDeviceRowById(id: string): Promise<boolean> {
  const res = await db
    .delete(pushSubscriptions)
    .where(eq(pushSubscriptions.id, id))
    .returning({ id: pushSubscriptions.id });
  return res.length > 0;
}

/**
 * Lists push devices for actor.
 */
export async function listPushDevicesForActor(actor: PushActor): Promise<PushSubscriptionRecord[]> {
  return db
    .select()
    .from(pushSubscriptions)
    .where(actorWhere(actor))
    .orderBy(desc(pushSubscriptions.lastUsedAt), desc(pushSubscriptions.createdAt));
}

/**
 * Retrieves enabled push devices for actor.
 */
export async function getEnabledPushDevicesForActor(actor: PushActor): Promise<PushDevice[]> {
  const rows = await db
    .select()
    .from(pushSubscriptions)
    .where(and(actorWhere(actor), isNull(pushSubscriptions.disabledAt)));
  return rows.map(toPushDevice);
}

/**
 * Retrieves push subscriptions for user.
 */
export async function getPushSubscriptionsForUser(
  userId: string,
): Promise<PushSubscriptionRecord[]> {
  return db
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), isNull(pushSubscriptions.disabledAt)));
}

/**
 * Handles mark push device sent.
 */
export async function markPushDeviceSent(id: string): Promise<void> {
  await db
    .update(pushSubscriptions)
    .set({
      failureCount: 0,
      disabledAt: null,
      lastUsedAt: new Date(),
    })
    .where(eq(pushSubscriptions.id, id));
}

/**
 * Handles mark push device failed.
 */
export async function markPushDeviceFailed(id: string, disableThreshold = 5): Promise<void> {
  await db
    .update(pushSubscriptions)
    .set({
      failureCount: sql`${pushSubscriptions.failureCount} + 1`,
      disabledAt: sql`CASE WHEN ${pushSubscriptions.failureCount} + 1 >= ${disableThreshold} THEN NOW() ELSE ${pushSubscriptions.disabledAt} END`,
    })
    .where(eq(pushSubscriptions.id, id));
}

// Housekeeping
/**
 * Handles cleanup old notifications.
 */
export async function cleanupOldNotifications(retentionDays = 90): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const now = new Date();

  const deleted = await db
    .delete(notifications)
    .where(
      or(
        and(lt(notifications.readAt, cutoff), isNull(notifications.archivedAt)),
        lt(notifications.expiresAt, now),
      )!,
    )
    .returning({ id: notifications.id });

  return deleted.length;
}
