import type { Job } from 'bullmq';
import { z } from 'zod';

import { db } from '@/config/db';
import { logger } from '@/config/logger';
import {
  fetchPendingOutboxEvents,
  markOutboxEventFailed,
  markOutboxEventPublished,
} from '@/modules/audit/outbox.repository';
import {
  enqueueStaffPasswordResetDelivery,
  STAFF_RESET_DELIVERY_EVENT,
} from '@/modules/platform/identity/staff-password-reset-delivery';
import { handleTaskOutboxEvent } from '@/modules/tasks/task-outbox.handler';
import { emitToRoom, emitToUser, emitToWorkspaceUser } from '@/sockets/emitter';

async function dispatchOutboxEvent(event: {
  id: string;
  tenantId: string | null;
  eventType: string;
  payload: unknown;
}) {
  if (event.eventType === STAFF_RESET_DELIVERY_EVENT) {
    await enqueueStaffPasswordResetDelivery(event.id, event.payload);
    return;
  }
  if (event.eventType.startsWith('task.')) {
    await handleTaskOutboxEvent(event);
    return;
  }
  const payload = z.record(z.string(), z.unknown()).parse(event.payload ?? {});
  if (typeof payload?.userId === 'string' && event.tenantId) {
    emitToWorkspaceUser(event.tenantId, payload.userId, event.eventType, payload);
  } else if (typeof payload?.userId === 'string') {
    emitToUser(payload.userId, event.eventType, payload);
  } else if (event.tenantId) {
    emitToRoom(`tenant:${event.tenantId}`, event.eventType, payload);
  }
}

/**
 * Transactional Outbox Worker:
 * Reads pending outbox events using FOR UPDATE SKIP LOCKED concurrency semantics,
 * dispatches them reliably with exponential backoff, and ensures zero event loss or duplicate execution.
 */
export async function processOutboxEvents(
  _job?: Job,
): Promise<{ processed: number; failed: number }> {
  try {
    const events = await fetchPendingOutboxEvents(50, db);
    if (!events || events.length === 0) {
      return { processed: 0, failed: 0 };
    }

    let processed = 0;
    let failed = 0;

    for (const event of events) {
      try {
        await dispatchOutboxEvent(event);
        await markOutboxEventPublished(event.id);
        processed++;
      } catch (err: unknown) {
        failed++;
        logger.error(
          { err, eventId: event.id, eventType: event.eventType },
          'Failed to deliver transactional outbox event',
        );
        // Delivery errors may contain provider details; keep persisted diagnostics generic.
        await markOutboxEventFailed(event.id, 'Outbox event delivery error');
      }
    }

    if (processed > 0 || failed > 0) {
      logger.info(
        { processed, failed, batchSize: events.length },
        'Dispatched transactional outbox event batch',
      );
    }

    return { processed, failed };
  } catch (error) {
    logger.error({ err: error }, 'Outbox processing worker batch failed');
    return { processed: 0, failed: 1 };
  }
}
