import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';

import * as service from '../services/platform-whatsapp.service';
import type {
  AddPlatformPhoneNumberDto,
  ConnectPlatformWhatsAppDto,
  CreatePlatformWhatsAppTemplateDto,
  PlatformWhatsAppQueryDto,
  SendPlatformWhatsAppMessageDto,
} from '../services/platform-whatsapp.service';

export const listCrossTenantOperations = (resource: 'conversations' | 'campaigns' | 'contacts') =>
  asyncHandler(async (req: Request, res: Response) => {
    const result = await service.listCrossTenantOperations(
      resource,
      req.valid!.query as PlatformWhatsAppQueryDto,
    );
    AppResponse.ok(result).send(res);
  });

export const getPlatformAccount = asyncHandler(async (_req: Request, res: Response) => {
  const account = await service.getPlatformAccount();
  AppResponse.ok(account).send(res);
});

export const connectPlatformAccount = asyncHandler(async (req: Request, res: Response) => {
  const account = await service.connectPlatformAccount(
    req.staff!.id,
    req.valid!.body as ConnectPlatformWhatsAppDto,
  );
  AppResponse.ok(account, 'Platform WhatsApp Business account connected').send(res);
});

export const disconnectPlatformAccount = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.disconnectPlatformAccount();
  AppResponse.ok(result, 'Platform WhatsApp Business account disconnected').send(res);
});

export const listPlatformPhoneNumbers = asyncHandler(async (_req: Request, res: Response) => {
  const numbers = await service.listPlatformPhoneNumbers();
  AppResponse.ok(numbers).send(res);
});

export const addPlatformPhoneNumber = asyncHandler(async (req: Request, res: Response) => {
  const number = await service.addPlatformPhoneNumber(req.valid!.body as AddPlatformPhoneNumberDto);
  AppResponse.created(number, 'Platform WhatsApp phone number added').send(res);
});

export const listPlatformTemplates = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformTemplates(req.valid!.query as PlatformWhatsAppQueryDto);
  AppResponse.ok(result).send(res);
});

export const createPlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const created = await service.createPlatformTemplate(
    req.staff!.id,
    req.valid!.body as CreatePlatformWhatsAppTemplateDto,
  );
  AppResponse.created(created, 'Platform WhatsApp template created').send(res);
});

export const deletePlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as { id: string };
  const result = await service.deletePlatformTemplate(id);
  AppResponse.ok(result, 'Platform WhatsApp template deleted').send(res);
});

export const sendPlatformMessage = asyncHandler(async (req: Request, res: Response) => {
  const message = await service.sendPlatformMessage(
    req.staff!.id,
    req.valid!.body as SendPlatformWhatsAppMessageDto,
  );
  AppResponse.created(message, 'Platform WhatsApp message sent').send(res);
});

export const listPlatformMessages = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformMessages(req.valid!.query as PlatformWhatsAppQueryDto);
  AppResponse.ok(result).send(res);
});

export const listCrossTenantAccounts = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantAccounts(
    req.valid!.query as PlatformWhatsAppQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const disconnectCrossTenantAccount = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId } = req.valid!.params as { tenantId: string };
  const result = await service.disconnectCrossTenantAccount(tenantId);
  AppResponse.ok(result, 'Tenant WhatsApp account disconnected').send(res);
});

export const listCrossTenantPhoneNumbers = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantPhoneNumbers(
    req.valid!.query as PlatformWhatsAppQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const listCrossTenantTemplates = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantTemplates(
    req.valid!.query as PlatformWhatsAppQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const listCrossTenantMessages = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantMessages(
    req.valid!.query as PlatformWhatsAppQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const listCrossTenantUsage = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantUsage(req.valid!.query as PlatformWhatsAppQueryDto);
  AppResponse.ok(result).send(res);
});
