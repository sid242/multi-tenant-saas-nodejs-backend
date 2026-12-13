import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';

import { db, type Database, type DbExecutor } from '@/config/db';
import { outboxEvents, type NewOutboxEvent, type OutboxEvent } from '@/db/schema/index';

const DEFAULT_OUTBOX_LEASE_MS = 60_000;

/**
 * Inserts an event into the transactional outbox table within the caller's transaction/executor.
 */
export async function insertOutboxEvent(
  event: NewOutboxEvent,
  executor: DbExecutor = db,
): Promise<OutboxEvent> {
  const [created] = await executor.insert(outboxEvents).values(event).returning();
  return created!;
}

/**
 * Fetches pending outbox events ready to be dispatched by the worker/relay.
 */
export async function fetchPendingOutboxEvents(
  limit = 50,
  executor: DbExecutor = db,
): Promise<OutboxEvent[]> {
  return executor
    .select()
    .from(outboxEvents)
    .where(eq(outboxEvents.status, 'PENDING'))
    .orderBy(asc(outboxEvents.createdAt))
    .limit(limit)
    .for('update', { skipLocked: true });
}

/**
 * Atomically claims due PENDING outbox events and recovers expired PROCESSING leases
 * using FOR UPDATE SKIP LOCKED and a unique per-claim fencing token.
 */
export async function claimPendingOutboxEvents(
  limit = 50,
  executor: Database = db,
  options: { leaseMs?: number; now?: Date } = {},
): Promise<OutboxEvent[]> {
  const now = options.now ?? new Date();
  const leaseMs = options.leaseMs ?? DEFAULT_OUTBOX_LEASE_MS;

  return executor.transaction(async (tx) => {
    const dueRows = await tx
      .select()
      .from(outboxEvents)
      .where(
        or(
          and(
            eq(outboxEvents.status, 'PENDING'),
            or(isNull(outboxEvents.nextAttemptAt), lte(outboxEvents.nextAttemptAt, now)),
          ),
          and(
            eq(outboxEvents.status, 'PROCESSING'),
            isNotNull(outboxEvents.leaseExpiresAt),
            lte(outboxEvents.leaseExpiresAt, now),
          ),
        ),
      )
      .orderBy(asc(outboxEvents.createdAt))
      .limit(limit)
      .for('update', { skipLocked: true });

    if (dueRows.length === 0) {
      return [];
    }

    const exhaustedIds = dueRows.filter((r) => r.retryCount >= r.maxRetries).map((r) => r.id);
    if (exhaustedIds.length > 0) {
      await tx
        .update(outboxEvents)
        .set({
          status: 'FAILED',
          claimToken: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          lastError: 'Outbox claim lease expired after max retries',
          updatedAt: now,
        })
        .where(inArray(outboxEvents.id, exhaustedIds));
    }

    const claimable = dueRows.filter((r) => r.retryCount < r.maxRetries);
    if (claimable.length === 0) {
      return [];
    }

    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const claimed: OutboxEvent[] = [];
    for (const row of claimable) {
      const claimToken = randomUUID();
      const [updated] = await tx
        .update(outboxEvents)
        .set({
          status: 'PROCESSING',
          claimToken,
          leaseExpiresAt,
          nextAttemptAt: null,
          updatedAt: now,
        })
        .where(eq(outboxEvents.id, row.id))
        .returning();
      if (updated) {
        claimed.push(updated);
      }
    }

    return claimed;
  });
}

/**
 * Marks an outbox event as published. When `claimToken` is supplied, enforces fenced CAS.
 */
export async function markOutboxEventPublished(
  id: string,
  executor: DbExecutor = db,
  claimToken?: string | null,
): Promise<OutboxEvent | null> {
  const whereClause = claimToken
    ? and(
        eq(outboxEvents.id, id),
        eq(outboxEvents.status, 'PROCESSING'),
        eq(outboxEvents.claimToken, claimToken),
      )
    : eq(outboxEvents.id, id);

  const [updated] = await executor
    .update(outboxEvents)
    .set({
      status: 'PUBLISHED',
      processedAt: new Date(),
      claimToken: null,
      leaseExpiresAt: null,
      nextAttemptAt: null,
      updatedAt: new Date(),
    })
    .where(whereClause)
    .returning();
  return updated ?? null;
}

/**
 * Records a delivery failure on an outbox event with retry count increment.
 * When `claimToken` is supplied, enforces fenced CAS so stale workers cannot overwrite newer claims.
 */
export async function markOutboxEventFailed(
  id: string,
  error: string,
  executor: DbExecutor = db,
  claimToken?: string | null,
  retryDelayMs = 0,
): Promise<OutboxEvent | null> {
  const whereClause = claimToken
    ? and(
        eq(outboxEvents.id, id),
        eq(outboxEvents.status, 'PROCESSING'),
        eq(outboxEvents.claimToken, claimToken),
      )
    : eq(outboxEvents.id, id);

  const nextAttempt = retryDelayMs > 0 ? new Date(Date.now() + retryDelayMs) : null;

  const [updated] = await executor
    .update(outboxEvents)
    .set({
      status: sql`CASE WHEN "retryCount" + 1 >= "maxRetries" THEN 'FAILED'::"OutboxStatus" ELSE 'PENDING'::"OutboxStatus" END`,
      retryCount: sql`"retryCount" + 1`,
      claimToken: null,
      leaseExpiresAt: null,
      nextAttemptAt: nextAttempt
        ? sql`CASE WHEN "retryCount" + 1 >= "maxRetries" THEN NULL ELSE ${nextAttempt} END`
        : null,
      lastError: error,
      updatedAt: new Date(),
    })
    .where(whereClause)
    .returning();
  return updated ?? null;
}
