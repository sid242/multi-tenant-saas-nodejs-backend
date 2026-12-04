import { randomUUID } from 'node:crypto';
import type { z } from 'zod';

import { env } from '@/config/env';
import { redis } from '@/config/redis';
import { AppError } from '@/lib/errors';
import { getClientHost } from '@/lib/request-context';
import { createDownloadUrl, createUploadPost } from '@/lib/s3';
import { safeFilename } from '@/lib/utils';

import * as attachmentRepo from '../repositories/whatsapp-attachment.repository';
import * as messageRepo from '../repositories/whatsapp-message.repository';
import {
  WHATSAPP_SAFE_INLINE_IMAGE_TYPES,
  type downloadWhatsAppAttachmentQuerySchema,
  type presignWhatsAppAttachmentSchema,
} from '../validators/whatsapp.dto';

export type PresignWhatsAppAttachmentInput = z.infer<typeof presignWhatsAppAttachmentSchema>;
export type DownloadWhatsAppAttachmentQuery = z.infer<typeof downloadWhatsAppAttachmentQuerySchema>;

export interface WhatsAppPresignGrant {
  tenantId: string;
  userId: string;
  conversationId: string | null;
  mimeType: string;
  sizeBytes: number;
  filename: string;
}

/**
 * Handles presign attachment upload.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param input - Input parameter.
 */
export async function presignAttachmentUpload(
  tenantId: string,
  userId: string,
  input: PresignWhatsAppAttachmentInput,
) {
  const maxBytes = env.S3_MAX_UPLOAD_MB * 1024 * 1024;
  if (input.sizeBytes > maxBytes) {
    throw AppError.badRequest(`File exceeds maximum allowed size of ${env.S3_MAX_UPLOAD_MB}MB`);
  }

  const fileId = randomUUID();
  const cleanName = safeFilename(input.filename);
  const key = `whatsapp/${tenantId}/${fileId}/${cleanName}`;
  const post = await createUploadPost({
    key,
    contentType: input.mimeType,
    clientHost: getClientHost(),
  });

  const grant: WhatsAppPresignGrant = {
    tenantId,
    userId,
    conversationId: input.conversationId ?? null,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    filename: cleanName,
  };

  await redis.set(`whatsapp:presign:${key}`, JSON.stringify(grant), 'EX', 900);

  return {
    id: fileId,
    key,
    filename: cleanName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    uploadUrl: post.url,
    fields: post.fields,
  };
}

/**
 * Handles consume presigned attachment.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param key - Input parameter.
 * @param conversationId - Input parameter.
 */
export async function consumePresignedAttachment(
  tenantId: string,
  userId: string,
  key: string,
  conversationId?: string,
): Promise<WhatsAppPresignGrant> {
  const expectedPrefix = `whatsapp/${tenantId}/`;
  if (!key.startsWith(expectedPrefix)) {
    throw AppError.forbidden('Attachment key does not belong to this workspace');
  }

  const grantKey = `whatsapp:presign:${key}`;
  const raw = await redis.getdel(grantKey);
  if (!raw) {
    throw AppError.badRequest('Attachment upload grant expired or not found; re-upload required');
  }

  const grant = JSON.parse(raw) as WhatsAppPresignGrant;
  if (grant.tenantId !== tenantId || grant.userId !== userId) {
    throw AppError.forbidden('Attachment upload grant does not match the authenticated actor');
  }
  if (grant.conversationId && conversationId && grant.conversationId !== conversationId) {
    throw AppError.forbidden('Attachment upload grant is bound to a different conversation');
  }

  return grant;
}

/**
 * Lists message attachments.
 * @param tenantId - Input parameter.
 * @param messageId - Input parameter.
 */
export async function listMessageAttachments(tenantId: string, messageId: string) {
  const message = await messageRepo.findMessageById(tenantId, messageId);
  if (!message) {
    throw AppError.notFound('Message not found');
  }
  return attachmentRepo.listAttachmentsForMessage(tenantId, messageId);
}

/**
 * Retrieves attachment download url.
 * @param tenantId - Input parameter.
 * @param messageId - Input parameter.
 * @param attachmentId - Input parameter.
 * @param query - Input parameter.
 */
export async function getAttachmentDownloadUrl(
  tenantId: string,
  messageId: string,
  attachmentId: string,
  query: DownloadWhatsAppAttachmentQuery,
) {
  const attachment = await attachmentRepo.findAttachmentById(tenantId, messageId, attachmentId);
  if (!attachment) {
    throw AppError.notFound('Attachment not found');
  }
  if (attachment.storageKey.startsWith('whatsapp-inbound/')) {
    throw AppError.badRequest(
      'Inbound provider media is stored remotely and has no local object key',
    );
  }

  const safeDisposition = WHATSAPP_SAFE_INLINE_IMAGE_TYPES.has(attachment.mimeType)
    ? query.disposition
    : 'attachment';

  const downloadUrl = await createDownloadUrl(attachment.storageKey, 300, {
    filename: attachment.filename,
    contentType: attachment.mimeType,
    disposition: safeDisposition,
    clientHost: getClientHost(),
  });

  return { downloadUrl, attachment };
}
