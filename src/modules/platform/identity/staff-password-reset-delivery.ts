import { createHash } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import { staffPasswordResets } from '@/db/schema';
import { decrypt } from '@/lib/crypto';
import { emailQueue } from '@/queues';

export const STAFF_RESET_DELIVERY_EVENT = 'platform_staff.password_reset_delivery';
export const STAFF_RESET_DELIVERY_CONTEXT = 'staff-password-reset-delivery';
const envelopeSchema = z.object({ encryptedDelivery: z.string() }).strict();
const deliverySchema = z.object({
  to: z.string().email(),
  name: z.string(),
  token: z.string().regex(/^[a-f0-9]{64}$/),
  resetUrl: z.string().url(),
});

/**
 * Enqueue a still-valid recovery email from the durable, encrypted outbox record.
 * @param eventId Outbox ID used to deduplicate queue delivery across relay retries.
 * @param payload Encrypted recovery delivery envelope.
 * @returns Resolves after enqueueing, or when a superseded/consumed/expired link is skipped.
 * @throws On invalid ciphertext, invalid payloads, database failure or queue failure for retry.
 */
export async function enqueueStaffPasswordResetDelivery(eventId: string, payload: unknown) {
  const envelope = envelopeSchema.parse(payload);
  const delivery = deliverySchema.parse(
    JSON.parse(decrypt(envelope.encryptedDelivery, { context: STAFF_RESET_DELIVERY_CONTEXT })),
  );
  const [reset] = await db
    .select({ id: staffPasswordResets.id })
    .from(staffPasswordResets)
    .where(
      and(
        eq(
          staffPasswordResets.tokenHash,
          createHash('sha256').update(delivery.token).digest('hex'),
        ),
        isNull(staffPasswordResets.consumedAt),
        gt(staffPasswordResets.expiresAt, new Date()),
      ),
    );
  if (!reset) return;
  await emailQueue.add('password-reset', delivery, { jobId: `staff-password-reset-${eventId}` });
}
