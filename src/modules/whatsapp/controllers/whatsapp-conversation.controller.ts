import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';

import * as convService from '../services/whatsapp-conversation.service';
import {
  conversationAssignmentSchema,
  listConversationsSchema,
  whatsAppPaginationSchema,
} from '../validators/whatsapp.dto';

export const listConversations = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const { status, limit, offset } = listConversationsSchema.parse(req.valid?.query ?? req.query);
  const conversations = await convService.listConversations(tenantId, status, limit, offset);
  AppResponse.ok(conversations, 'Conversations fetched successfully').send(res);
});

export const getConversationMessages = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const id = req.params.id as string;
  const { limit, offset } = whatsAppPaginationSchema.parse(req.valid?.query ?? req.query);
  const messages = await convService.getConversationMessages(tenantId, id, limit, offset);
  AppResponse.ok(messages, 'Conversation messages fetched successfully').send(res);
});

export const replyToConversation = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const id = req.params.id as string;
  const result = await convService.replyToConversation(tenantId, userId, id, req.body.text);
  AppResponse.ok(result, 'Reply sent successfully').send(res);
});

export const assignConversation = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const id = req.params.id as string;
  const data = conversationAssignmentSchema.parse(req.valid?.body ?? req.body);
  const result = await convService.assignConversation(tenantId, userId, id, data.staffId, data);
  AppResponse.ok(result, 'Conversation assignment updated').send(res);
});

export const getOverview = asyncHandler(async (req: Request, res: Response) => {
  AppResponse.ok(await convService.getOverview(req.tenant!.id), 'Inbox overview fetched').send(res);
});
