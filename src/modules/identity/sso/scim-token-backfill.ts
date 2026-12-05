import { and, asc, eq, gt, or } from 'drizzle-orm';

import type { Database } from '@/config/db';
import { tenantScimTokens } from '@/db/schema';
import { withPlatformTransaction } from '@/db/tenancy/rls';

/**
 * Copy a frozen legacy token inventory into the primary registry. Existing
 * primary rows are authoritative: never overwrite rotation or revocation state.
 * A conflict aborts the batch and requires operator reconciliation.
 */
export async function backfillScimTokens(tenantId: string, source: Database): Promise<number> {
  let cursor: string | undefined;
  let copied = 0;
  for (;;) {
    const rows = await withPlatformTransaction(
      (tx) =>
        tx
          .select()
          .from(tenantScimTokens)
          .where(
            and(
              eq(tenantScimTokens.tenantId, tenantId),
              cursor ? gt(tenantScimTokens.id, cursor) : undefined,
            ),
          )
          .orderBy(asc(tenantScimTokens.id))
          .limit(200),
      source,
    );
    if (!rows.length) return copied;
    copied += await withPlatformTransaction(async (tx) => {
      let inserted = 0;
      for (const row of rows) {
        const added = await tx
          .insert(tenantScimTokens)
          .values(row)
          .onConflictDoNothing()
          .returning({ id: tenantScimTokens.id });
        if (added.length) {
          inserted++;
          continue;
        }
        const existing = await tx
          .select()
          .from(tenantScimTokens)
          .where(
            or(eq(tenantScimTokens.id, row.id), eq(tenantScimTokens.tokenHash, row.tokenHash)),
          );
        const record = existing[0];
        if (
          existing.length !== 1 ||
          !record ||
          record.id !== row.id ||
          record.tenantId !== tenantId ||
          record.tokenHash !== row.tokenHash
        )
          throw new Error('SCIM registry conflict; reconcile token identity before continuing');
        // A legacy revocation must never become active in the central registry.
        if (row.status === 'REVOKED' && record.status !== 'REVOKED')
          await tx
            .update(tenantScimTokens)
            .set({ status: 'REVOKED', updatedAt: new Date() })
            .where(eq(tenantScimTokens.id, row.id));
      }
      return inserted;
    });
    cursor = rows[rows.length - 1]?.id;
    if (!cursor) throw new Error('SCIM backfill cursor missing');
  }
}
