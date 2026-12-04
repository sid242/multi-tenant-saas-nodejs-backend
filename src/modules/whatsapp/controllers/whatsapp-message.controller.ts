import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import * as messageRepo from '../repositories/whatsapp-message.repository';
import * as attachmentService from '../services/whatsapp-attachment.service';
import * as messageService from '../services/whatsapp-message.service';
import {
  downloadWhatsAppAttachmentQuerySchema,
  listMessagesSchema,
  presignWhatsAppAttachmentSchema,
  whatsAppAttachmentParamsSchema,
  whatsAppIdParamsSchema,
} from '../validators/whatsapp.dto';

export const presignAttachment = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const body = presignWhatsAppAttachmentSchema.parse(req.valid?.body ?? req.body);
  const result = await attachmentService.presignAttachmentUpload(tenantId, userId, body);
  AppResponse.created(result, 'WhatsApp attachment upload URL generated').send(res);
});

export const listMessageAttachments = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const { id } = whatsAppIdParamsSchema.parse(req.valid?.params ?? req.params);
  const attachments = await attachmentService.listMessageAttachments(tenantId, id);
  AppResponse.ok(attachments, 'Message attachments fetched successfully').send(res);
});

export const downloadMessageAttachment = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const { id, attachmentId } = whatsAppAttachmentParamsSchema.parse(
    req.valid?.params ?? req.params,
  );
  const query = downloadWhatsAppAttachmentQuerySchema.parse(req.valid?.query ?? req.query);
  const result = await attachmentService.getAttachmentDownloadUrl(
    tenantId,
    id,
    attachmentId,
    query,
  );
  AppResponse.ok(result, 'Attachment download URL generated').send(res);
});

export const sendTemplateMessage = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const message = await messageService.sendTemplateMessage(tenantId, userId, req.body);
  AppResponse.ok(message, 'WhatsApp template message sent successfully').send(res);
});

export const sendTextMessage = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const message = await messageService.sendTextMessage(tenantId, userId, req.body);
  AppResponse.ok(message, 'WhatsApp text message sent successfully').send(res);
});

export const sendMediaMessage = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const message = await messageService.sendMediaMessage(tenantId, userId, req.body);
  AppResponse.ok(message, 'WhatsApp media message sent successfully').send(res);
});

export const listMessages = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const { contactId, conversationId, phoneNumberId, limit, offset } = listMessagesSchema.parse(
    req.valid?.query ?? req.query,
  );

  const messages = await messageRepo.listMessages({
    tenantId,
    contactId,
    conversationId,
    phoneNumberId,
    limit,
    offset,
  });

  AppResponse.ok(messages, 'Messages fetched successfully').send(res);
});

export const getMessage = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const id = req.params.id as string;
  const message = await messageRepo.findMessageById(tenantId, id);
  if (!message) throw AppError.notFound('Message not found');
  AppResponse.ok(message, 'Message fetched successfully').send(res);
});
