import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';

import {
  tenantMembers,
  whatsAppBusinessAccounts,
  whatsAppContacts,
  whatsAppConversations,
  whatsAppPhoneNumbers,
  type NewWhatsAppConversationRecord,
  type WhatsAppConversationRecord,
} from '@/db/schema';
import type { WhatsAppConversationStatus } from '@/db/schema/enums';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { mergeDefined } from '@/lib/merge-defined';
import {
  enforceProposedResource,
  resourceActionFlag,
  resourcePolicyWhere,
  resourceRequest,
} from '@/modules/pbac/pbac.resource-scope';

import { WHATSAPP_PERMISSIONS as P } from '../whatsapp.permissions';
import { accountPolicyWhere } from './whatsapp-account.repository';
import { contactReadScope } from './whatsapp-contact.repository';

/**
 * Handles conversation policy where.
 * @param tenantId - Input parameter.
 */
export async function conversationPolicyWhere(tenantId: string) {
  return resourcePolicyWhere(
    tenantId,
    'whatsapp-conversations',
    getTableColumns(whatsAppConversations),
  );
}
async function conversationActions(tenantId: string) {
  const columns = getTableColumns(whatsAppConversations);
  const accountScope = await accountPolicyWhere(tenantId);
  const sourceVisible = sql<boolean>`EXISTS (SELECT 1 FROM ${whatsAppPhoneNumbers} INNER JOIN ${whatsAppBusinessAccounts} ON ${whatsAppBusinessAccounts.id} = ${whatsAppPhoneNumbers.businessAccountId} AND ${whatsAppBusinessAccounts.tenantId} = ${whatsAppPhoneNumbers.tenantId} WHERE ${whatsAppPhoneNumbers.tenantId} = ${whatsAppConversations.tenantId} AND ${whatsAppPhoneNumbers.phoneNumberId} = ${whatsAppConversations.phoneNumberId} ${accountScope ? sql`AND ${accountScope}` : sql``})`;
  const contactScope = await contactReadScope(tenantId);
  const contactVisible = sql<boolean>`EXISTS (SELECT 1 FROM ${whatsAppContacts} WHERE ${whatsAppContacts.tenantId} = ${whatsAppConversations.tenantId} AND ${whatsAppContacts.id} = ${whatsAppConversations.contactId} ${contactScope ? sql`AND ${contactScope}` : sql``})`;
  return {
    canReply: and(
      sourceVisible,
      contactVisible,
      await resourceActionFlag(
        tenantId,
        'whatsapp-conversations',
        'reply',
        columns,
        P.CONVERSATION_REPLY,
      ),
    )!,
    canAssign: await resourceActionFlag(
      tenantId,
      'whatsapp-conversations',
      'assign',
      columns,
      P.CONVERSATION_ASSIGN,
    ),
  };
}

// The legacy API calls this a staff ID, but it references User, not PlatformStaff.
/**
 * Finds active assignee.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 */
export async function findActiveAssignee(tenantId: string, userId: string): Promise<string | null> {
  const [member] = await tenantDb()
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.userId, userId),
        eq(tenantMembers.status, 'ACTIVE'),
      ),
    )
    .limit(1);
  return member?.id ?? null;
}

/**
 * Finds active assignee by member id.
 * @param tenantId - Input parameter.
 * @param memberId - Input parameter.
 */
export async function findActiveAssigneeByMemberId(
  tenantId: string,
  memberId: string,
): Promise<{ memberId: string; userId: string } | null> {
  const [member] = await tenantDb()
    .select({ memberId: tenantMembers.id, userId: tenantMembers.userId })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.id, memberId),
        eq(tenantMembers.status, 'ACTIVE'),
      ),
    )
    .limit(1);
  return member ?? null;
}

/**
 * Finds conversation by contact and phone.
 * @param tenantId - Input parameter.
 * @param phoneNumberId - Input parameter.
 * @param contactId - Input parameter.
 */
export async function findConversationByContactAndPhone(
  tenantId: string,
  phoneNumberId: string,
  contactId: string,
): Promise<WhatsAppConversationRecord | undefined> {
  const [conv] = await tenantDb()
    .select()
    .from(whatsAppConversations)
    .where(
      and(
        eq(whatsAppConversations.tenantId, tenantId),
        eq(whatsAppConversations.phoneNumberId, phoneNumberId),
        eq(whatsAppConversations.contactId, contactId),
        await conversationPolicyWhere(tenantId),
      ),
    )
    .limit(1);
  return conv;
}

/**
 * Finds conversation by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function findConversationById(
  tenantId: string,
  id: string,
): Promise<WhatsAppConversationRecord | undefined> {
  const [conv] = await tenantDb()
    .select({ ...getTableColumns(whatsAppConversations), ...(await conversationActions(tenantId)) })
    .from(whatsAppConversations)
    .where(
      and(
        eq(whatsAppConversations.id, id),
        eq(whatsAppConversations.tenantId, tenantId),
        await conversationPolicyWhere(tenantId),
      ),
    )
    .limit(1);
  return conv;
}

/**
 * Lists conversations.
 * @param tenantId - Input parameter.
 * @param status - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listConversations(
  tenantId: string,
  status?: string,
  limit = 50,
  offset = 0,
): Promise<WhatsAppConversationRecord[]> {
  const conditions = [eq(whatsAppConversations.tenantId, tenantId)];
  if (status) {
    conditions.push(eq(whatsAppConversations.status, status as WhatsAppConversationStatus));
  }

  return tenantDb()
    .select({ ...getTableColumns(whatsAppConversations), ...(await conversationActions(tenantId)) })
    .from(whatsAppConversations)
    .where(and(...conditions, await conversationPolicyWhere(tenantId)))
    .orderBy(desc(whatsAppConversations.lastMessageAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Creates conversation.
 * @param data - Input parameter.
 * @param trustedActorUserId - Input parameter.
 */
export async function createConversation(
  data: NewWhatsAppConversationRecord,
  trustedActorUserId?: string,
): Promise<WhatsAppConversationRecord> {
  const executor = tenantDb();
  const actorUserId = resourceRequest()?.user?.id ?? trustedActorUserId;
  const createdByMemberId = await resolveActorMemberId(data.tenantId, actorUserId, executor);
  const scope = await memberOrgDefaults(data.tenantId, actorUserId, executor);
  const assignedMemberId = await resolveActorMemberId(
    data.tenantId,
    data.assignedStaffId,
    executor,
  );
  const record = { ...data, ...scope, createdByMemberId, assignedMemberId };
  await enforceProposedResource('whatsapp-conversations', record);
  const [created] = await executor.insert(whatsAppConversations).values(record).returning();
  return created!;
}

/**
 * Updates conversation.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param patch - Input parameter.
 * @param options - Input parameter.
 */
export async function updateConversation(
  tenantId: string,
  id: string,
  patch: Partial<NewWhatsAppConversationRecord>,
  options?: { trustedAssignedMemberId?: string | null },
): Promise<WhatsAppConversationRecord | undefined> {
  const executor = tenantDb();
  const existing = await findConversationById(tenantId, id);
  if (!existing) return undefined;
  const assignedMemberId =
    options?.trustedAssignedMemberId !== undefined
      ? options.trustedAssignedMemberId
      : patch.assignedStaffId === undefined
        ? undefined
        : await resolveActorMemberId(tenantId, patch.assignedStaffId, executor);
  const proposed = {
    ...mergeDefined(existing, patch),
    assignedMemberId: assignedMemberId === undefined ? existing.assignedMemberId : assignedMemberId,
    id,
    tenantId,
    createdByMemberId: existing.createdByMemberId,
  };
  await validateOrgScope(tenantId, proposed, executor);
  await enforceProposedResource('whatsapp-conversations', proposed);
  const [updated] = await executor
    .update(whatsAppConversations)
    .set({
      ...patch,
      assignedMemberId,
      id,
      tenantId,
      createdByMemberId: existing.createdByMemberId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppConversations.id, id),
        eq(whatsAppConversations.tenantId, tenantId),
        await conversationPolicyWhere(tenantId),
      ),
    )
    .returning();
  return updated;
}
