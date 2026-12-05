import type { DatabaseTransaction } from '@/config/db';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import * as fileRepo from '@/modules/files/files.repository';

import { findPublicApiMembers } from './developers.repository';

/** Commit each database unit of work before an HTTP response is sent. */
export async function withPublicApiTenant<T>(
  tenantId: string,
  query: (tx: DatabaseTransaction) => Promise<T>,
): Promise<T> {
  const database = await getTenantDb(tenantId);
  return withTenantTransaction(tenantId, query, database);
}
/**
 * Lists public api members.
 */
export async function listPublicApiMembers(tenantId: string) {
  return withPublicApiTenant(tenantId, () => findPublicApiMembers(tenantId));
}
/**
 * Lists public api files.
 */
export async function listPublicApiFiles(tenantId: string, page: number, limit: number) {
  return withPublicApiTenant(tenantId, () =>
    fileRepo.findFiles({ tenantId, limit, offset: (page - 1) * limit }),
  );
}
