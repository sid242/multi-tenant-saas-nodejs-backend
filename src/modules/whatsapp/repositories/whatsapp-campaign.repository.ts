import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';

import {
  whatsAppCampaignRecipients,
  whatsAppCampaigns,
  type NewWhatsAppCampaignRecipientRecord,
  type NewWhatsAppCampaignRecord,
  type WhatsAppCampaignRecipientRecord,
  type WhatsAppCampaignRecord,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { validateOrgScope } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import { mergeDefined } from '@/lib/merge-defined';
import { enforceProposedResource, resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import { whatsAppCampaignActions, whatsAppOrgScope } from '../whatsapp.policy';

async function recipientPolicy(tenantId: string) {
  const scope = await resourcePolicyWhere(
    tenantId,
    'whatsapp-campaigns',
    getTableColumns(whatsAppCampaigns),
  );
  return scope
    ? sql`EXISTS (SELECT 1 FROM ${whatsAppCampaigns} WHERE ${whatsAppCampaigns.id} = ${whatsAppCampaignRecipients.campaignId} AND ${whatsAppCampaigns.tenantId} = ${whatsAppCampaignRecipients.tenantId} AND ${scope})`
    : undefined;
}

/**
 * Lists campaigns.
 * @param tenantId - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listCampaigns(
  tenantId: string,
  limit = 50,
  offset = 0,
): Promise<WhatsAppCampaignRecord[]> {
  return tenantDb()
    .select({ ...getTableColumns(whatsAppCampaigns), ...(await whatsAppCampaignActions(tenantId)) })
    .from(whatsAppCampaigns)
    .where(
      and(
        eq(whatsAppCampaigns.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-campaigns',
          getTableColumns(whatsAppCampaigns),
        ),
      ),
    )
    .orderBy(desc(whatsAppCampaigns.createdAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Finds campaign by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function findCampaignById(
  tenantId: string,
  id: string,
): Promise<WhatsAppCampaignRecord | undefined> {
  const [campaign] = await tenantDb()
    .select({ ...getTableColumns(whatsAppCampaigns), ...(await whatsAppCampaignActions(tenantId)) })
    .from(whatsAppCampaigns)
    .where(
      and(
        eq(whatsAppCampaigns.id, id),
        eq(whatsAppCampaigns.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-campaigns',
          getTableColumns(whatsAppCampaigns),
        ),
      ),
    )
    .limit(1);
  return campaign;
}

/**
 * Creates campaign.
 * @param data - Input parameter.
 */
export async function createCampaign(
  data: NewWhatsAppCampaignRecord,
): Promise<WhatsAppCampaignRecord> {
  const executor = tenantDb();
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdBy, executor);
  const scope = await whatsAppOrgScope(data.tenantId, data.createdBy, data);
  await enforceProposedResource('whatsapp-campaigns', { ...data, ...scope, createdByMemberId });
  const [created] = await executor
    .insert(whatsAppCampaigns)
    .values({ ...data, ...scope, createdByMemberId })
    .returning();
  return created!;
}

/**
 * Updates campaign.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param patch - Input parameter.
 */
export async function updateCampaign(
  tenantId: string,
  id: string,
  patch: Partial<NewWhatsAppCampaignRecord>,
): Promise<WhatsAppCampaignRecord | undefined> {
  const existing = await findCampaignById(tenantId, id);
  if (!existing) return undefined;
  await validateOrgScope(
    tenantId,
    { departmentId: patch.departmentId, shiftId: patch.shiftId },
    tenantDb(),
  );
  await enforceProposedResource('whatsapp-campaigns', {
    ...mergeDefined(existing, patch),
    tenantId,
    id,
    createdByMemberId: existing.createdByMemberId,
  });
  const [updated] = await tenantDb()
    .update(whatsAppCampaigns)
    .set({
      ...patch,
      tenantId: undefined,
      id: undefined,
      createdBy: undefined,
      createdByMemberId: undefined,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppCampaigns.id, id),
        eq(whatsAppCampaigns.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-campaigns',
          getTableColumns(whatsAppCampaigns),
        ),
      ),
    )
    .returning();
  return updated;
}

/**
 * Adds campaign recipients.
 * @param recipients - Input parameter.
 */
export async function addCampaignRecipients(
  recipients: NewWhatsAppCampaignRecipientRecord[],
): Promise<void> {
  if (recipients.length === 0) return;
  for (const parent of new Map(
    recipients.map((recipient) => [`${recipient.tenantId}:${recipient.campaignId}`, recipient]),
  ).values()) {
    if (!(await findCampaignById(parent.tenantId, parent.campaignId)))
      throw AppError.notFound('Campaign not found');
  }
  await tenantDb().insert(whatsAppCampaignRecipients).values(recipients);
}

/**
 * Lists campaign recipients.
 * @param tenantId - Input parameter.
 * @param campaignId - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listCampaignRecipients(
  tenantId: string,
  campaignId: string,
  limit = 100,
  offset = 0,
): Promise<WhatsAppCampaignRecipientRecord[]> {
  return tenantDb()
    .select()
    .from(whatsAppCampaignRecipients)
    .where(
      and(
        and(eq(whatsAppCampaignRecipients.tenantId, tenantId), await recipientPolicy(tenantId)),
        eq(whatsAppCampaignRecipients.campaignId, campaignId),
      ),
    )
    .limit(limit)
    .offset(offset);
}

/**
 * Lists pending campaign recipients.
 * @param tenantId - Input parameter.
 * @param campaignId - Input parameter.
 * @param limit - Input parameter.
 */
export async function listPendingCampaignRecipients(
  tenantId: string,
  campaignId: string,
  limit = 200,
): Promise<WhatsAppCampaignRecipientRecord[]> {
  return tenantDb()
    .select()
    .from(whatsAppCampaignRecipients)
    .where(
      and(
        and(eq(whatsAppCampaignRecipients.tenantId, tenantId), await recipientPolicy(tenantId)),
        eq(whatsAppCampaignRecipients.campaignId, campaignId),
        eq(whatsAppCampaignRecipients.status, 'PENDING'),
      ),
    )
    .limit(limit);
}

/**
 * Updates campaign recipient.
 * @param tenantId - Input parameter.
 * @param recipientId - Input parameter.
 * @param patch - Input parameter.
 */
export async function updateCampaignRecipient(
  tenantId: string,
  recipientId: string,
  patch: Partial<NewWhatsAppCampaignRecipientRecord>,
): Promise<WhatsAppCampaignRecipientRecord | undefined> {
  const [updated] = await tenantDb()
    .update(whatsAppCampaignRecipients)
    .set({
      ...patch,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppCampaignRecipients.id, recipientId),
        and(eq(whatsAppCampaignRecipients.tenantId, tenantId), await recipientPolicy(tenantId)),
      ),
    )
    .returning();
  return updated;
}

/**
 * Retrieves campaign recipient summary.
 * @param tenantId - Input parameter.
 * @param campaignId - Input parameter.
 */
export async function getCampaignRecipientSummary(
  tenantId: string,
  campaignId: string,
): Promise<{
  total: number;
  pending: number;
  sent: number;
  failed: number;
  suppressed: number;
}> {
  const rows = await tenantDb()
    .select({
      status: whatsAppCampaignRecipients.status,
      count: sql<number>`count(*)::int`,
    })
    .from(whatsAppCampaignRecipients)
    .where(
      and(
        and(eq(whatsAppCampaignRecipients.tenantId, tenantId), await recipientPolicy(tenantId)),
        eq(whatsAppCampaignRecipients.campaignId, campaignId),
      ),
    )
    .groupBy(whatsAppCampaignRecipients.status);

  const summary = { total: 0, pending: 0, sent: 0, failed: 0, suppressed: 0 };
  for (const row of rows) {
    summary.total += row.count;
    if (row.status === 'PENDING') summary.pending += row.count;
    else if (row.status === 'SENT') summary.sent += row.count;
    else if (row.status === 'FAILED') summary.failed += row.count;
    else if (row.status === 'SUPPRESSED') summary.suppressed += row.count;
  }
  return summary;
}

/**
 * Handles increment campaign counters.
 * @param tenantId - Input parameter.
 * @param campaignId - Input parameter.
 * @param type - Input parameter.
 */
export async function incrementCampaignCounters(
  tenantId: string,
  campaignId: string,
  type: 'accepted' | 'delivered' | 'read' | 'failed',
): Promise<void> {
  const columnMap = {
    accepted: whatsAppCampaigns.acceptedCount,
    delivered: whatsAppCampaigns.deliveredCount,
    read: whatsAppCampaigns.readCount,
    failed: whatsAppCampaigns.failedCount,
  };

  const col = columnMap[type];
  if (!col) return;

  await tenantDb()
    .update(whatsAppCampaigns)
    .set({
      [type === 'accepted'
        ? 'acceptedCount'
        : type === 'delivered'
          ? 'deliveredCount'
          : type === 'read'
            ? 'readCount'
            : 'failedCount']: sql`${col} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppCampaigns.id, campaignId),
        eq(whatsAppCampaigns.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-campaigns',
          getTableColumns(whatsAppCampaigns),
        ),
      ),
    );
}
