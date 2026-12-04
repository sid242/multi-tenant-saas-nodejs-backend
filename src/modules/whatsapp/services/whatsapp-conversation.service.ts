import { AppError } from '@/lib/errors';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import * as contactRepo from '../repositories/whatsapp-contact.repository';
import * as convRepo from '../repositories/whatsapp-conversation.repository';
import * as messageRepo from '../repositories/whatsapp-message.repository';
import { sendTextMessage } from './whatsapp-message.service';

/**
 * Lists conversations.
 * @param tenantId - Input parameter.
 * @param status - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listConversations(tenantId: string, status?: string, limit = 50, offset = 0) {
  const conversations = await convRepo.listConversations(tenantId, status, limit, offset);

  // Attach contact details
  const enriched = await Promise.all(
    conversations.map(async (conv) => {
      const contact = await contactRepo.findContactById(tenantId, conv.contactId);
      const isWindowOpen = conv.customerServiceWindowExpiresAt
        ? conv.customerServiceWindowExpiresAt > new Date()
        : false;

      return {
        ...conv,
        contactName: contact?.displayName || contact?.phoneNumber,
        contactPhone: contact?.phoneNumber,
        isWindowOpen,
      };
    }),
  );

  return enriched;
}

/**
 * Retrieves conversation messages.
 * @param tenantId - Input parameter.
 * @param conversationId - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function getConversationMessages(
  tenantId: string,
  conversationId: string,
  limit = 50,
  offset = 0,
) {
  const conv = await convRepo.findConversationById(tenantId, conversationId);
  if (!conv) {
    throw AppError.notFound('Conversation not found');
  }

  const messages = await messageRepo.listMessages({
    tenantId,
    conversationId,
    limit,
    offset,
  });

  return messages;
}

/**
 * Handles reply to conversation.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param conversationId - Input parameter.
 * @param text - Input parameter.
 */
export async function replyToConversation(
  tenantId: string,
  userId: string,
  conversationId: string,
  text: string,
) {
  const conv = await convRepo.findConversationById(tenantId, conversationId);
  if (!conv) {
    throw AppError.notFound('Conversation not found');
  }

  const contact = await contactRepo.findContactById(tenantId, conv.contactId);
  if (!contact) {
    throw AppError.notFound('Customer contact not found');
  }

  return sendTextMessage(tenantId, userId, {
    phoneNumberId: conv.phoneNumberId,
    to: contact.phoneNumber,
    text,
  });
}

/**
 * Assigns conversation.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param conversationId - Input parameter.
 * @param staffId - Input parameter.
 * @param scope - Input parameter.
 */
export async function assignConversation(
  tenantId: string,
  userId: string,
  conversationId: string,
  staffId: string | null | undefined,
  scope: {
    assignedMemberId?: string | null;
    memberId?: string | null;
    departmentId?: string | null;
    shiftId?: string | null;
  } = {},
) {
  const conv = await convRepo.findConversationById(tenantId, conversationId);
  if (!conv) {
    throw AppError.notFound('Conversation not found');
  }

  const requestedMemberId =
    scope.assignedMemberId !== undefined ? scope.assignedMemberId : scope.memberId;

  let resolvedStaffId: string | null = null;
  let resolvedMemberId: string | null = null;

  if (requestedMemberId !== undefined) {
    if (requestedMemberId) {
      const activeMember = await convRepo.findActiveAssigneeByMemberId(tenantId, requestedMemberId);
      if (!activeMember) {
        throw AppError.badRequest('Invalid assigned member');
      }
      resolvedMemberId = activeMember.memberId;
      resolvedStaffId = activeMember.userId;
    }
  } else if (staffId) {
    const memberId = await convRepo.findActiveAssignee(tenantId, staffId);
    if (!memberId) {
      throw AppError.badRequest('Invalid assigned member');
    }
    resolvedMemberId = memberId;
    resolvedStaffId = staffId;
  }

  const updated = await convRepo.updateConversation(
    tenantId,
    conversationId,
    {
      assignedStaffId: resolvedStaffId,
      departmentId: scope.departmentId,
      shiftId: scope.shiftId,
    },
    { trustedAssignedMemberId: resolvedMemberId },
  );

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:conversation:assigned',
    entityType: 'whatsapp_conversation',
    entityId: conversationId,
    metadata: { assignedMemberId: resolvedMemberId, assignedStaffId: resolvedStaffId },
  });

  return updated;
}
