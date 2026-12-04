import { and, eq } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import { tenantMembers } from '@/db/schema/tenancy/tenant-members';

/** Resolve attribution in the same database as the write, including dedicated databases. */
export async function resolveActorMemberId(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
  executor: DbExecutor,
): Promise<string | null> {
  if (!tenantId || !userId) return null;
  const [member] = await executor
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
    .limit(1);
  return member?.id ?? null;
}
