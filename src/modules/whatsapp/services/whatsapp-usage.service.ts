import * as usageRepo from '../repositories/whatsapp-usage.repository';

/**
 * Retrieves usage summary.
 */
export async function getUsageSummary(tenantId: string) {
  return usageRepo.getUsageSummary(tenantId);
}

/**
 * Lists usage messages.
 */
export async function listUsageMessages(tenantId: string, limit = 50, offset = 0) {
  return usageRepo.listUsageRecords(tenantId, limit, offset);
}
