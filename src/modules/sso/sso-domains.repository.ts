import { and, eq, isNotNull } from 'drizzle-orm';

import { tenantSsoDomains } from '@/db/schema';
import { assertTenantScope, primaryDbHandle } from '@/db/tenancy/context';

export const ssoDomainRepo = {
  /**
   * Lists the target value.
   * @param tenantId - Input parameter.
   */
  list(tenantId: string) {
    assertTenantScope(tenantId);
    return primaryDbHandle()
      .select()
      .from(tenantSsoDomains)
      .where(eq(tenantSsoDomains.tenantId, tenantId));
  },
  /**
   * Handles verified owner.
   * @param domain - Input parameter.
   */
  async verifiedOwner(domain: string) {
    const [record] = await primaryDbHandle()
      .select()
      .from(tenantSsoDomains)
      .where(and(eq(tenantSsoDomains.domain, domain), isNotNull(tenantSsoDomains.verifiedAt)))
      .limit(1);
    return record;
  },
  /**
   * Finds the target value.
   * @param tenantId - Input parameter.
   * @param id - Input parameter.
   */
  async find(tenantId: string, id: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .select()
      .from(tenantSsoDomains)
      .where(and(eq(tenantSsoDomains.tenantId, tenantId), eq(tenantSsoDomains.id, id)))
      .limit(1);
    return record;
  },
  /**
   * Creates the target value.
   * @param tenantId - Input parameter.
   * @param domain - Input parameter.
   * @param verificationToken - Input parameter.
   */
  async create(tenantId: string, domain: string, verificationToken: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .insert(tenantSsoDomains)
      .values({ tenantId, domain, verificationToken })
      .onConflictDoNothing({ target: [tenantSsoDomains.tenantId, tenantSsoDomains.domain] })
      .returning();
    return record;
  },
  /**
   * Verifies the target value.
   * @param tenantId - Input parameter.
   * @param id - Input parameter.
   */
  async verify(tenantId: string, id: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .update(tenantSsoDomains)
      .set({ verifiedAt: new Date() })
      .where(and(eq(tenantSsoDomains.tenantId, tenantId), eq(tenantSsoDomains.id, id)))
      .returning();
    return record;
  },
  /**
   * Removes the target value.
   * @param tenantId - Input parameter.
   * @param id - Input parameter.
   */
  async remove(tenantId: string, id: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .delete(tenantSsoDomains)
      .where(and(eq(tenantSsoDomains.tenantId, tenantId), eq(tenantSsoDomains.id, id)))
      .returning();
    return record;
  },
};
