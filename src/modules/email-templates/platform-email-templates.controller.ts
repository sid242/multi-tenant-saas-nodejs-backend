import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';

import type {
  CreateEmailTemplateInput,
  TemplateIdAndVersionParamDto,
  TemplateIdParamDto,
  TestSendEmailTemplateDto,
  UpdateEmailTemplateDto,
} from './email-templates.dto';
import * as service from './platform-email-templates.service';
import type {
  PlatformListDeliveryLogsQueryDto,
  PlatformListEmailTemplatesQueryDto,
} from './platform-email-templates.service';

export const listPlatformTemplates = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformTemplates(
    req.valid!.query as PlatformListEmailTemplatesQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const getPlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as TemplateIdParamDto;
  const template = await service.getPlatformTemplate(id);
  AppResponse.ok(template).send(res);
});

export const createPlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const created = await service.createPlatformTemplate(
    req.staff!.id,
    req.valid!.body as CreateEmailTemplateInput,
  );
  AppResponse.created(created, 'Platform email template created').send(res);
});

export const updatePlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as TemplateIdParamDto;
  const updated = await service.updatePlatformTemplate(
    id,
    req.staff!.id,
    req.valid!.body as UpdateEmailTemplateDto,
  );
  AppResponse.ok(updated, 'Platform email template updated').send(res);
});

export const deletePlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as TemplateIdParamDto;
  const result = await service.deletePlatformTemplate(id);
  AppResponse.ok(result, 'Platform email template deleted').send(res);
});

export const listPlatformTemplateVersions = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as TemplateIdParamDto;
  const versions = await service.listPlatformTemplateVersions(id);
  AppResponse.ok(versions).send(res);
});

export const rollbackPlatformTemplateVersion = asyncHandler(async (req: Request, res: Response) => {
  const { id, version } = req.valid!.params as TemplateIdAndVersionParamDto;
  const updated = await service.rollbackPlatformTemplateVersion(id, version, req.staff!.id);
  AppResponse.ok(updated, `Rolled back to version ${version}`).send(res);
});

export const testSendPlatformTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as TemplateIdParamDto;
  const result = await service.testSendPlatformTemplate(
    id,
    req.staff!.id,
    req.valid!.body as TestSendEmailTemplateDto,
  );
  AppResponse.ok(result, 'Test email sent').send(res);
});

export const listPlatformDeliveryLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listPlatformDeliveryLogs(
    req.valid!.query as PlatformListDeliveryLogsQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const listCrossTenantTemplates = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantTemplates(
    req.valid!.query as PlatformListEmailTemplatesQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const createCrossTenantTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId } = req.valid!.params as { tenantId: string };
  const created = await service.createCrossTenantTemplate(
    tenantId,
    req.valid!.body as CreateEmailTemplateInput,
  );
  AppResponse.created(created, 'Tenant email template created').send(res);
});

export const updateCrossTenantTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId, id } = req.valid!.params as { tenantId: string; id: string };
  const updated = await service.updateCrossTenantTemplate(
    tenantId,
    id,
    req.valid!.body as UpdateEmailTemplateDto,
  );
  AppResponse.ok(updated, 'Tenant email template updated').send(res);
});

export const deleteCrossTenantTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId, id } = req.valid!.params as { tenantId: string; id: string };
  const result = await service.deleteCrossTenantTemplate(tenantId, id);
  AppResponse.ok(result, 'Tenant email template deleted').send(res);
});

export const testSendCrossTenantTemplate = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId, id } = req.valid!.params as { tenantId: string; id: string };
  const result = await service.testSendCrossTenantTemplate(
    tenantId,
    id,
    req.valid!.body as TestSendEmailTemplateDto,
  );
  AppResponse.ok(result, 'Test email sent').send(res);
});

export const listCrossTenantDeliveryLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listCrossTenantDeliveryLogs(
    req.valid!.query as PlatformListDeliveryLogsQueryDto,
  );
  AppResponse.ok(result).send(res);
});
