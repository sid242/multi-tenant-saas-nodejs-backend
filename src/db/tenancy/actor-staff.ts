import { eq } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '@/config/db';
import { platformStaff } from '@/db/schema/platform/platform-staff';

/** System/provider labels are preserved in legacy fields and have no staff identity. */
export async function resolveActorStaffId(
  actorId: string | null | undefined,
  executor: DbExecutor,
): Promise<string | null> {
  if (!z.string().uuid().safeParse(actorId).success) return null;
  const [staff] = await executor
    .select({ id: platformStaff.id })
    .from(platformStaff)
    .where(eq(platformStaff.id, actorId!))
    .limit(1);
  return staff?.id ?? null;
}
