import { and, asc, eq, inArray } from 'drizzle-orm';

import {
  whatsAppMessageAttachments,
  whatsAppMessages,
  type NewWhatsAppMessageAttachmentRecord,
  type WhatsAppMessageAttachmentRecord,
} from '@/db/schema';
import { assertTenantScope, tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';

import { messageParentScope } from './whatsapp-message.repository';

/**
 * Persists an attachment row only after verifying the parent message belongs to
 * the tenant and is visible under the caller's conversation scope.
 */
export async function createAttachment(
  data: NewWhatsAppMessageAttachmentRecord,
): Promise<WhatsAppMessageAttachmentRecord> {
  assertTenantScope(data.tenantId);
  const scope = await messageParentScope(data.tenantId);
  const [parent] = await tenantDb()
    .select({ id: whatsAppMessages.id })
    .from(whatsAppMessages)
    .where(
      and(
        eq(whatsAppMessages.tenantId, data.tenantId),
        eq(whatsAppMessages.id, data.messageId),
        scope,
      ),
    )
    .limit(1);

  if (!parent) {
    throw AppError.forbidden('Message is unavailable for this attachment');
  }

  const [created] = await tenantDb().insert(whatsAppMessageAttachments).values(data).returning();
  return created!;
}

/**
 * Lists attachments for message.
 * @param tenantId - Input parameter.
 * @param messageId - Input parameter.
 */
export async function listAttachmentsForMessage(
  tenantId: string,
  messageId: string,
): Promise<WhatsAppMessageAttachmentRecord[]> {
  assertTenantScope(tenantId);
  const scope = await messageParentScope(tenantId);
  const rows = await tenantDb()
    .select({ attachment: whatsAppMessageAttachments })
    .from(whatsAppMessageAttachments)
    .innerJoin(
      whatsAppMessages,
      and(
        eq(whatsAppMessages.tenantId, whatsAppMessageAttachments.tenantId),
        eq(whatsAppMessages.id, whatsAppMessageAttachments.messageId),
      ),
    )
    .where(
      and(
        eq(whatsAppMessageAttachments.tenantId, tenantId),
        eq(whatsAppMessageAttachments.messageId, messageId),
        scope,
      ),
    )
    .orderBy(asc(whatsAppMessageAttachments.createdAt));

  return rows.map((r) => r.attachment);
}

/**
 * Lists attachments for messages.
 * @param tenantId - Input parameter.
 * @param messageIds - Input parameter.
 */
export async function listAttachmentsForMessages(
  tenantId: string,
  messageIds: string[],
): Promise<Map<string, WhatsAppMessageAttachmentRecord[]>> {
  assertTenantScope(tenantId);
  const uniqueIds = Array.from(new Set(messageIds)).filter(Boolean);
  if (uniqueIds.length === 0) return new Map();

  const scope = await messageParentScope(tenantId);
  const rows = await tenantDb()
    .select({ attachment: whatsAppMessageAttachments })
    .from(whatsAppMessageAttachments)
    .innerJoin(
      whatsAppMessages,
      and(
        eq(whatsAppMessages.tenantId, whatsAppMessageAttachments.tenantId),
        eq(whatsAppMessages.id, whatsAppMessageAttachments.messageId),
      ),
    )
    .where(
      and(
        eq(whatsAppMessageAttachments.tenantId, tenantId),
        inArray(whatsAppMessageAttachments.messageId, uniqueIds),
        scope,
      ),
    )
    .orderBy(asc(whatsAppMessageAttachments.createdAt));

  const map = new Map<string, WhatsAppMessageAttachmentRecord[]>();
  for (const row of rows) {
    const list = map.get(row.attachment.messageId) ?? [];
    list.push(row.attachment);
    map.set(row.attachment.messageId, list);
  }
  return map;
}

/**
 * Finds attachment by id.
 * @param tenantId - Input parameter.
 * @param messageId - Input parameter.
 * @param attachmentId - Input parameter.
 */
export async function findAttachmentById(
  tenantId: string,
  messageId: string,
  attachmentId: string,
): Promise<WhatsAppMessageAttachmentRecord | undefined> {
  assertTenantScope(tenantId);
  const scope = await messageParentScope(tenantId);
  const [row] = await tenantDb()
    .select({ attachment: whatsAppMessageAttachments })
    .from(whatsAppMessageAttachments)
    .innerJoin(
      whatsAppMessages,
      and(
        eq(whatsAppMessages.tenantId, whatsAppMessageAttachments.tenantId),
        eq(whatsAppMessages.id, whatsAppMessageAttachments.messageId),
      ),
    )
    .where(
      and(
        eq(whatsAppMessageAttachments.tenantId, tenantId),
        eq(whatsAppMessageAttachments.messageId, messageId),
        eq(whatsAppMessageAttachments.id, attachmentId),
        scope,
      ),
    )
    .limit(1);

  return row?.attachment;
}
