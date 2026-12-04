import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';

import {
  whatsAppMessages,
  whatsAppUsageRecords,
  type NewWhatsAppUsageRecord,
  type WhatsAppUsageRecord,
} from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { resourcePolicyWhere, resourceRequest } from '@/modules/pbac/pbac.resource-scope';

import { messageParentScope } from './whatsapp-message.repository';

async function usageWhere(tenantId: string) {
  const req = resourceRequest();
  const messageScope = await messageParentScope(tenantId);
  const parent =
    !req || req.membership?.roles?.includes('OWNER') || req.isSupportSession
      ? undefined
      : sql`EXISTS (SELECT 1 FROM ${whatsAppMessages} WHERE ${whatsAppMessages.tenantId} = ${whatsAppUsageRecords.tenantId} AND ${whatsAppMessages.providerMessageId} = ${whatsAppUsageRecords.providerMessageId} AND ${whatsAppMessages.phoneNumberId} = ${whatsAppUsageRecords.phoneNumberId} ${messageScope ? sql`AND ${messageScope}` : sql``})`;
  return and(
    eq(whatsAppUsageRecords.tenantId, tenantId),
    parent,
    await resourcePolicyWhere(tenantId, 'whatsapp-usage', getTableColumns(whatsAppUsageRecords)),
  );
}

/**
 * Records usage.
 * @param data - Input parameter.
 */
export async function recordUsage(data: NewWhatsAppUsageRecord): Promise<WhatsAppUsageRecord> {
  const [created] = await tenantDb().insert(whatsAppUsageRecords).values(data).returning();
  return created!;
}

/**
 * Retrieves usage summary.
 * @param tenantId - Input parameter.
 */
export async function getUsageSummary(tenantId: string): Promise<{
  totalMessages: number;
  totalEstimatedCost: string;
  estimatedCostByCurrency: Array<{ currency: string; estimatedCost: string }>;
  categoryBreakdown: Array<{ category: string; count: number }>;
}> {
  const conditions = await usageWhere(tenantId);
  const costs = await tenantDb()
    .select({
      currency: whatsAppUsageRecords.currency,
      estimatedCost: sql<string>`sum(${whatsAppUsageRecords.estimatedCost})::text`,
      totalMessages: sql<number>`sum(count(*)) over ()::int`,
      legacyTotalCost: sql<string>`sum(sum(${whatsAppUsageRecords.estimatedCost})) over ()::text`,
    })
    .from(whatsAppUsageRecords)
    .where(conditions)
    .groupBy(whatsAppUsageRecords.currency)
    .orderBy(asc(whatsAppUsageRecords.currency));

  const categories = await tenantDb()
    .select({
      category: whatsAppUsageRecords.templateCategory,
      count: sql<number>`count(*)::int`,
    })
    .from(whatsAppUsageRecords)
    .where(conditions)
    .groupBy(whatsAppUsageRecords.templateCategory);

  return {
    totalMessages: costs[0]?.totalMessages ?? 0,
    // Retain the original field for older clients. New clients use the currency breakdown.
    totalEstimatedCost: costs[0]?.legacyTotalCost ?? '0.00',
    estimatedCostByCurrency: costs.map(({ currency, estimatedCost }) => ({
      currency,
      estimatedCost,
    })),
    categoryBreakdown: categories,
  };
}

/**
 * Lists usage records.
 * @param tenantId - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listUsageRecords(
  tenantId: string,
  limit = 50,
  offset = 0,
): Promise<WhatsAppUsageRecord[]> {
  return tenantDb()
    .select()
    .from(whatsAppUsageRecords)
    .where(await usageWhere(tenantId))
    .orderBy(desc(whatsAppUsageRecords.messageTimestamp))
    .limit(limit)
    .offset(offset);
}
