import { z } from 'zod';

const count = z.number().int().nonnegative();
export const platformSummaryResponseDto = z.object({
  workspaces: z.object({ total: count, byStatus: z.record(z.string(), count) }),
  staff: z.object({ total: count, active: count }).nullable(),
  plans: z.object({ total: count, active: count }).nullable(),
  activeSupportSessions: count.nullable(),
  recentAuditEvents: z
    .array(
      z.object({
        id: z.string(),
        action: z.string(),
        actorName: z.string().nullable(),
        actorEmail: z.string().nullable(),
        targetType: z.string(),
        targetId: z.string().nullable(),
        createdAt: z.string(),
      }),
    )
    .nullable(),
  recentDatabaseOperations: z
    .array(
      z.object({
        id: z.string(),
        tenantId: z.string(),
        kind: z.string(),
        status: z.string(),
        createdAt: z.string(),
        finishedAt: z.string().nullable(),
      }),
    )
    .nullable(),
  generatedAt: z.string(),
});
