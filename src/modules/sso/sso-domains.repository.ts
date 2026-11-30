import { and, eq, isNotNull } from 'drizzle-orm';

import { tenantSsoDomains } from '@/db/schema';
import { assertTenantScope, primaryDbHandle } from '@/db/tenancy/context';

export const ssoDomainRepo = {
  list(tenantId: string) {
    assertTenantScope(tenantId);
    return primaryDbHandle()
      .select()
      .from(tenantSsoDomains)
      .where(eq(tenantSsoDomains.tenantId, tenantId));
  },
  async verifiedOwner(domain: string) {
    const [record] = await primaryDbHandle()
      .select()
      .from(tenantSsoDomains)
      .where(and(eq(tenantSsoDomains.domain, domain), isNotNull(tenantSsoDomains.verifiedAt)))
      .limit(1);
    return record;
  },
  async find(tenantId: string, id: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .select()
      .from(tenantSsoDomains)
      .where(and(eq(tenantSsoDomains.tenantId, tenantId), eq(tenantSsoDomains.id, id)))
      .limit(1);
    return record;
  },
  async create(tenantId: string, domain: string, verificationToken: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .insert(tenantSsoDomains)
      .values({ tenantId, domain, verificationToken })
      .onConflictDoNothing({ target: [tenantSsoDomains.tenantId, tenantSsoDomains.domain] })
      .returning();
    return record;
  },
  async verify(tenantId: string, id: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .update(tenantSsoDomains)
      .set({ verifiedAt: new Date() })
      .where(and(eq(tenantSsoDomains.tenantId, tenantId), eq(tenantSsoDomains.id, id)))
      .returning();
    return record;
  },
  async remove(tenantId: string, id: string) {
    assertTenantScope(tenantId);
    const [record] = await primaryDbHandle()
      .delete(tenantSsoDomains)
      .where(and(eq(tenantSsoDomains.tenantId, tenantId), eq(tenantSsoDomains.id, id)))
      .returning();
    return record;
  },
};
