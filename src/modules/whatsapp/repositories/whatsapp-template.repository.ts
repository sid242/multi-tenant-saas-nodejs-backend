import { and, count, desc, eq, getTableColumns, ilike, sql } from 'drizzle-orm';

import {
  whatsAppTemplates,
  type NewWhatsAppTemplateRecord,
  type WhatsAppTemplateCategory,
  type WhatsAppTemplateRecord,
  type WhatsAppTemplateStatus,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { validateOrgScope } from '@/db/tenancy/org-scope';
import { mergeDefined } from '@/lib/merge-defined';
import { escapeLike } from '@/lib/utils';
import { enforceProposedResource, resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import { whatsAppOrgScope, whatsAppTemplateActions } from '../whatsapp.policy';

export interface ListTemplatesFilters {
  tenantId: string;
  category?: WhatsAppTemplateCategory;
  status?: WhatsAppTemplateStatus;
  language?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/**
 * Lists templates.
 * @param filters - Input parameter.
 */
export async function listTemplates(
  filters: ListTemplatesFilters,
): Promise<{ items: WhatsAppTemplateRecord[]; total: number }> {
  const conditions = [
    eq(whatsAppTemplates.tenantId, filters.tenantId),
    (await resourcePolicyWhere(
      filters.tenantId,
      'whatsapp-templates',
      getTableColumns(whatsAppTemplates),
    )) ?? sql`true`,
  ];

  if (filters.category) {
    conditions.push(eq(whatsAppTemplates.category, filters.category));
  }
  if (filters.status) {
    conditions.push(eq(whatsAppTemplates.status, filters.status));
  }
  if (filters.language) {
    conditions.push(eq(whatsAppTemplates.language, filters.language));
  }
  if (filters.search) {
    conditions.push(ilike(whatsAppTemplates.name, `%${escapeLike(filters.search)}%`));
  }

  const items = await tenantDb()
    .select({
      ...getTableColumns(whatsAppTemplates),
      ...(await whatsAppTemplateActions(filters.tenantId)),
    })
    .from(whatsAppTemplates)
    .where(and(...conditions))
    .orderBy(desc(whatsAppTemplates.createdAt))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);

  const [total] = await tenantDb()
    .select({ count: count() })
    .from(whatsAppTemplates)
    .where(and(...conditions));
  return { items, total: total?.count ?? 0 };
}

/**
 * Finds template by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function findTemplateById(
  tenantId: string,
  id: string,
): Promise<WhatsAppTemplateRecord | undefined> {
  const [template] = await tenantDb()
    .select({ ...getTableColumns(whatsAppTemplates), ...(await whatsAppTemplateActions(tenantId)) })
    .from(whatsAppTemplates)
    .where(
      and(
        eq(whatsAppTemplates.id, id),
        eq(whatsAppTemplates.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-templates',
          getTableColumns(whatsAppTemplates),
        ),
      ),
    )
    .limit(1);
  return template;
}

/**
 * Finds template by name.
 * @param tenantId - Input parameter.
 * @param name - Input parameter.
 * @param language - Input parameter.
 */
export async function findTemplateByName(
  tenantId: string,
  name: string,
  language = 'en',
): Promise<WhatsAppTemplateRecord | undefined> {
  const [template] = await tenantDb()
    .select()
    .from(whatsAppTemplates)
    .where(
      and(
        eq(whatsAppTemplates.tenantId, tenantId),
        eq(whatsAppTemplates.name, name),
        eq(whatsAppTemplates.language, language),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-templates',
          getTableColumns(whatsAppTemplates),
        ),
      ),
    )
    .limit(1);
  return template;
}

/**
 * Creates template.
 * @param data - Input parameter.
 */
export async function createTemplate(
  data: NewWhatsAppTemplateRecord,
): Promise<WhatsAppTemplateRecord> {
  const executor = tenantDb();
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdBy, executor);
  const updatedByMemberId =
    data.updatedBy === data.createdBy
      ? createdByMemberId
      : await resolveActorMemberId(data.tenantId, data.updatedBy, executor);
  const scope = await whatsAppOrgScope(data.tenantId, data.createdBy, data);
  await enforceProposedResource('whatsapp-templates', { ...data, ...scope, createdByMemberId });
  const [created] = await executor
    .insert(whatsAppTemplates)
    .values({ ...data, ...scope, createdByMemberId, updatedByMemberId })
    .returning();
  return created!;
}

/**
 * Updates template.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param patch - Input parameter.
 */
export async function updateTemplate(
  tenantId: string,
  id: string,
  patch: Partial<NewWhatsAppTemplateRecord>,
): Promise<WhatsAppTemplateRecord | undefined> {
  const executor = tenantDb();
  const existing = await findTemplateById(tenantId, id);
  if (!existing) return undefined;
  await validateOrgScope(
    tenantId,
    { departmentId: patch.departmentId, shiftId: patch.shiftId },
    executor,
  );
  await enforceProposedResource('whatsapp-templates', {
    ...mergeDefined(existing, patch),
    tenantId,
    id,
    createdByMemberId: existing.createdByMemberId,
  });
  const updatedByMemberId =
    patch.updatedBy === undefined
      ? undefined
      : await resolveActorMemberId(tenantId, patch.updatedBy, executor);
  const [updated] = await executor
    .update(whatsAppTemplates)
    .set({
      ...patch,
      tenantId: undefined,
      id: undefined,
      createdBy: undefined,
      createdByMemberId: undefined,
      updatedByMemberId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppTemplates.id, id),
        eq(whatsAppTemplates.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-templates',
          getTableColumns(whatsAppTemplates),
        ),
      ),
    )
    .returning();
  return updated;
}

/**
 * Deletes template.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function deleteTemplate(tenantId: string, id: string): Promise<boolean> {
  const [deleted] = await tenantDb()
    .delete(whatsAppTemplates)
    .where(
      and(
        eq(whatsAppTemplates.id, id),
        eq(whatsAppTemplates.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-templates',
          getTableColumns(whatsAppTemplates),
        ),
      ),
    )
    .returning();
  return !!deleted;
}
