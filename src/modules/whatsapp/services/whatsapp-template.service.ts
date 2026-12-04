import { AppError } from '@/lib/errors';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import { metaWhatsAppProvider } from '../providers/meta-cloud-api.provider';
import * as templateRepo from '../repositories/whatsapp-template.repository';
import type {
  TemplateComponentDefinition,
  WhatsAppTemplateCategory,
} from '../types/whatsapp-provider.types';
import { getDecryptedAccountToken } from './whatsapp-onboarding.service';

export interface CreateTemplateDto {
  departmentId?: string | null;
  shiftId?: string | null;
  name: string;
  category: WhatsAppTemplateCategory;
  language?: string;
  components: TemplateComponentDefinition[];
}

export interface UpdateTemplateDto {
  departmentId?: string | null;
  shiftId?: string | null;
  category?: WhatsAppTemplateCategory;
  components?: TemplateComponentDefinition[];
}

/**
 * Lists templates.
 * @param filters - Input parameter.
 */
export async function listTemplates(filters: templateRepo.ListTemplatesFilters) {
  return templateRepo.listTemplates(filters);
}

/**
 * Retrieves template by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function getTemplateById(tenantId: string, id: string) {
  const template = await templateRepo.findTemplateById(tenantId, id);
  if (!template) {
    throw AppError.notFound('WhatsApp template not found', {
      code: 'WHATSAPP_TEMPLATE_NOT_FOUND',
    });
  }
  return template;
}

/**
 * Creates draft template.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param dto - Input parameter.
 */
export async function createDraftTemplate(
  tenantId: string,
  userId: string,
  dto: CreateTemplateDto,
) {
  const { account } = await getDecryptedAccountToken(tenantId);

  // Normalize template name (Meta requires lowercase alphanumeric + underscore)
  const normalizedName = dto.name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]/g, '_');
  const language = dto.language || 'en';

  // Check unique name & language constraint
  const existing = await templateRepo.findTemplateByName(tenantId, normalizedName, language);
  if (existing) {
    throw AppError.conflict(
      `Template '${normalizedName}' with language '${language}' already exists`,
      { code: 'WHATSAPP_TEMPLATE_EXISTS' },
    );
  }

  const created = await templateRepo.createTemplate({
    tenantId,
    businessAccountId: account.id,
    name: normalizedName,
    category: dto.category,
    requestedCategory: dto.category,
    language,
    components: dto.components as unknown as Record<string, unknown>[],
    status: 'DRAFT',
    createdBy: userId,
    updatedBy: userId,
    departmentId: dto.departmentId,
    shiftId: dto.shiftId,
  });

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:template:created',
    entityType: 'whatsapp_template',
    entityId: created.id,
    metadata: { name: normalizedName, category: dto.category, language },
  });

  return created;
}

/**
 * Updates template.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 * @param dto - Input parameter.
 */
export async function updateTemplate(
  tenantId: string,
  userId: string,
  id: string,
  dto: UpdateTemplateDto,
) {
  const existing = await getTemplateById(tenantId, id);

  if (existing.status === 'SUBMITTED' || existing.status === 'PENDING') {
    throw AppError.badRequest('Cannot edit a template that is pending Meta approval');
  }

  const updated = await templateRepo.updateTemplate(tenantId, id, {
    departmentId: dto.departmentId,
    shiftId: dto.shiftId,
    category: dto.category ?? existing.category,
    components: dto.components
      ? (dto.components as unknown as Record<string, unknown>[])
      : existing.components,
    updatedBy: userId,
  });

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:template:updated',
    entityType: 'whatsapp_template',
    entityId: id,
    metadata: { name: existing.name },
  });

  return updated;
}

/**
 * Handles submit template to meta.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 */
export async function submitTemplateToMeta(tenantId: string, userId: string, id: string) {
  const template = await getTemplateById(tenantId, id);
  const { account, accessToken } = await getDecryptedAccountToken(
    tenantId,
    undefined,
    template.businessAccountId,
  );

  // Call Meta message_templates endpoint
  const metaResult = await metaWhatsAppProvider.createTemplate({
    wabaId: account.wabaId,
    accessToken,
    name: template.name,
    category: template.category as WhatsAppTemplateCategory,
    language: template.language,
    components: template.components as unknown as TemplateComponentDefinition[],
  });

  const updated = await templateRepo.updateTemplate(tenantId, id, {
    metaTemplateId: metaResult.id,
    status: metaResult.status || 'PENDING',
    approvedCategory: metaResult.category,
    submittedAt: new Date(),
    updatedBy: userId,
  });

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:template:submitted',
    entityType: 'whatsapp_template',
    entityId: id,
    metadata: {
      name: template.name,
      metaTemplateId: metaResult.id,
      status: metaResult.status,
    },
  });

  return updated;
}

/**
 * Synchronizes templates.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 */
export async function syncTemplates(tenantId: string, userId: string) {
  const { account, accessToken } = await getDecryptedAccountToken(tenantId);
  const remoteTemplates = await metaWhatsAppProvider.getTemplates({
    wabaId: account.wabaId,
    accessToken,
  });

  let syncedCount = 0;
  for (const remote of remoteTemplates) {
    const existing = await templateRepo.findTemplateByName(tenantId, remote.name, remote.language);
    if (existing) {
      await templateRepo.updateTemplate(tenantId, existing.id, {
        metaTemplateId: remote.id,
        status: remote.status,
        approvedCategory: remote.category,
        rejectionReason: remote.rejectionReason,
        qualityRating: remote.qualityRating,
        lastSyncedAt: new Date(),
        updatedBy: userId,
      });
      syncedCount++;
    } else {
      // Create local copy from remote
      await templateRepo.createTemplate({
        tenantId,
        businessAccountId: account.id,
        metaTemplateId: remote.id,
        name: remote.name,
        category: remote.category,
        requestedCategory: remote.category,
        approvedCategory: remote.category,
        language: remote.language,
        components: (remote.components ?? []) as unknown as Record<string, unknown>[],
        status: remote.status,
        rejectionReason: remote.rejectionReason,
        qualityRating: remote.qualityRating,
        lastSyncedAt: new Date(),
        createdBy: userId,
        updatedBy: userId,
      });
      syncedCount++;
    }
  }

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:templates:synced',
    entityType: 'whatsapp_template',
    entityId: account.id,
    metadata: { syncedCount },
  });

  return { success: true, count: syncedCount };
}

/**
 * Deletes template.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 */
export async function deleteTemplate(tenantId: string, userId: string, id: string) {
  const template = await getTemplateById(tenantId, id);
  const { account, accessToken } = await getDecryptedAccountToken(
    tenantId,
    undefined,
    template.businessAccountId,
  );

  // If already submitted to Meta, delete remotely
  if (template.metaTemplateId) {
    try {
      await metaWhatsAppProvider.deleteTemplate({
        wabaId: account.wabaId,
        accessToken,
        name: template.name,
        templateId: template.metaTemplateId,
      });
    } catch {
      // If template already removed from Meta, proceed with local deletion
    }
  }

  await templateRepo.deleteTemplate(tenantId, id);

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:template:deleted',
    entityType: 'whatsapp_template',
    entityId: id,
    metadata: { name: template.name, metaTemplateId: template.metaTemplateId },
  });

  return { success: true };
}
