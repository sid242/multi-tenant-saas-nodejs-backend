import { and, desc, eq, sql } from 'drizzle-orm';

import {
  whatsAppContacts,
  whatsAppConversations,
  whatsAppMessages,
  whatsAppTemplates,
  type NewWhatsAppMessageRecord,
  type WhatsAppMessageRecord,
} from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';
import { resourceRequest } from '@/modules/access/pbac/context/pbac.resource-scope';

import { conversationPolicyWhere } from './whatsapp-conversation.repository';

/** Orphaned legacy messages cannot inherit a scope; privileged/internal callers can inspect them. */
export async function messageParentScope(tenantId: string) {
  const req = resourceRequest();
  if (!req || req.membership?.roles?.includes('OWNER') || req.isSupportSession) return undefined;
  const scope = await conversationPolicyWhere(tenantId);
  return sql`EXISTS (SELECT 1 FROM ${whatsAppConversations} WHERE ${whatsAppConversations.tenantId} = ${whatsAppMessages.tenantId} AND ${whatsAppConversations.id} = ${whatsAppMessages.conversationId} ${scope ? sql`AND ${scope}` : sql``})`;
}

export interface ListMessagesFilters {
  tenantId: string;
  contactId?: string;
  conversationId?: string;
  phoneNumberId?: string;
  limit?: number;
  offset?: number;
}

export type WhatsAppMessageWithDetails = WhatsAppMessageRecord & {
  contactName?: string | null;
  contactPhone?: string | null;
  templateName?: string | null;
};

/**
 * Lists messages.
 */
export async function listMessages(
  filters: ListMessagesFilters,
): Promise<WhatsAppMessageWithDetails[]> {
  const conditions = [eq(whatsAppMessages.tenantId, filters.tenantId)];

  if (filters.contactId) {
    conditions.push(eq(whatsAppMessages.contactId, filters.contactId));
  }
  if (filters.conversationId) {
    conditions.push(eq(whatsAppMessages.conversationId, filters.conversationId));
  }
  if (filters.phoneNumberId) {
    conditions.push(eq(whatsAppMessages.phoneNumberId, filters.phoneNumberId));
  }

  const rows = await tenantDb()
    .select({
      message: whatsAppMessages,
      contactName: whatsAppContacts.displayName,
      contactPhone: whatsAppContacts.phoneNumber,
      templateName: whatsAppTemplates.name,
    })
    .from(whatsAppMessages)
    .leftJoin(whatsAppContacts, eq(whatsAppMessages.contactId, whatsAppContacts.id))
    .leftJoin(whatsAppTemplates, eq(whatsAppMessages.templateId, whatsAppTemplates.id))
    .where(and(...conditions, await messageParentScope(filters.tenantId)))
    .orderBy(desc(whatsAppMessages.createdAt))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);

  return rows.map((row) => ({
    ...row.message,
    contactName: row.contactName ?? null,
    contactPhone: row.contactPhone ?? null,
    templateName: row.templateName ?? null,
  }));
}

/**
 * Finds message by id.
 */
export async function findMessageById(
  tenantId: string,
  id: string,
): Promise<WhatsAppMessageRecord | undefined> {
  const [message] = await tenantDb()
    .select()
    .from(whatsAppMessages)
    .where(
      and(
        eq(whatsAppMessages.id, id),
        eq(whatsAppMessages.tenantId, tenantId),
        await messageParentScope(tenantId),
      ),
    )
    .limit(1);
  return message;
}

/**
 * Finds message by provider id.
 */
export async function findMessageByProviderId(
  tenantId: string,
  providerMessageId: string,
): Promise<WhatsAppMessageRecord | undefined> {
  const [message] = await tenantDb()
    .select()
    .from(whatsAppMessages)
    .where(
      and(
        eq(whatsAppMessages.tenantId, tenantId),
        eq(whatsAppMessages.providerMessageId, providerMessageId),
        await messageParentScope(tenantId),
      ),
    )
    .limit(1);
  return message;
}

/**
 * Finds message by idempotency key.
 */
export async function findMessageByIdempotencyKey(
  tenantId: string,
  idempotencyKey: string,
): Promise<WhatsAppMessageRecord | undefined> {
  const [message] = await tenantDb()
    .select()
    .from(whatsAppMessages)
    .where(
      and(
        eq(whatsAppMessages.tenantId, tenantId),
        eq(whatsAppMessages.idempotencyKey, idempotencyKey),
        await messageParentScope(tenantId),
      ),
    )
    .limit(1);
  return message;
}

/**
 * Creates message.
 */
export async function createMessage(
  data: NewWhatsAppMessageRecord,
): Promise<WhatsAppMessageRecord> {
  const req = resourceRequest();
  if (req && !req.membership?.roles?.includes('OWNER') && !req.isSupportSession) {
    const [parent] = data.conversationId
      ? await tenantDb()
          .select({ id: whatsAppConversations.id })
          .from(whatsAppConversations)
          .where(
            and(
              eq(whatsAppConversations.tenantId, data.tenantId),
              eq(whatsAppConversations.id, data.conversationId),
              await conversationPolicyWhere(data.tenantId),
            ),
          )
          .limit(1)
      : [];
    if (!parent) throw AppError.forbidden('Conversation is unavailable for this message');
  }
  try {
    const [created] = await tenantDb().insert(whatsAppMessages).values(data).returning();
    return created!;
  } catch (err: unknown) {
    // If concurrent requests raced on unique index (tenantId, idempotencyKey), return the existing record
    if (
      data.idempotencyKey &&
      err &&
      typeof err === 'object' &&
      'code' in err &&
      err.code === '23505'
    ) {
      const existing = await findMessageByIdempotencyKey(data.tenantId, data.idempotencyKey);
      if (existing) {
        return existing;
      }
    }
    throw err;
  }
}

/**
 * Updates message status.
 */
export async function updateMessageStatus(
  tenantId: string,
  messageId: string,
  patch: Partial<NewWhatsAppMessageRecord>,
): Promise<WhatsAppMessageRecord | undefined> {
  const [updated] = await tenantDb()
    .update(whatsAppMessages)
    .set({
      ...patch,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppMessages.id, messageId),
        eq(whatsAppMessages.tenantId, tenantId),
        await messageParentScope(tenantId),
      ),
    )
    .returning();
  return updated;
}
