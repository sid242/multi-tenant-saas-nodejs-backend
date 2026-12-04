import * as usageRepo from '../repositories/whatsapp-usage.repository';

/**
 * Retrieves usage summary.
 * @param tenantId - Input parameter.
 */
export async function getUsageSummary(tenantId: string) {
  return usageRepo.getUsageSummary(tenantId);
}

/**
 * Lists usage messages.
 * @param tenantId - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listUsageMessages(tenantId: string, limit = 50, offset = 0) {
  return usageRepo.listUsageRecords(tenantId, limit, offset);
}
