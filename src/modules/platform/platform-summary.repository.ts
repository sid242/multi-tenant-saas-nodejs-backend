import { and, desc, eq, gt, isNull, sql, type SQL } from 'drizzle-orm';

import { db } from '@/config/db';
import {
  plans,
  platformAuditLogs,
  platformStaff,
  platformSupportSessions,
  tenantDbOperations,
  tenants,
} from '@/db/schema';

export async function readPlatformSummary(
  scopes: {
    tenants?: SQL;
    staff?: SQL;
    plans?: SQL;
    support?: SQL;
    audit?: SQL;
    database?: SQL;
  },
  visible: { staff: boolean; plans: boolean; support: boolean; audit: boolean; database: boolean },
) {
  const [workspaces, staff, planCounts, support, audit, operations] = await Promise.all([
    db
      .select({ status: tenants.status, count: sql<number>`count(*)::int` })
      .from(tenants)
      .where(and(scopes.tenants, isNull(tenants.deletedAt)))
      .groupBy(tenants.status),
    visible.staff
      ? db
          .select({ status: platformStaff.status, count: sql<number>`count(*)::int` })
          .from(platformStaff)
          .where(scopes.staff)
          .groupBy(platformStaff.status)
      : null,
    visible.plans
      ? db
          .select({ active: plans.isActive, count: sql<number>`count(*)::int` })
          .from(plans)
          .where(scopes.plans)
          .groupBy(plans.isActive)
      : null,
    visible.support
      ? db
          .select({ count: sql<number>`count(*)::int` })
          .from(platformSupportSessions)
          .innerJoin(tenants, eq(tenants.id, platformSupportSessions.tenantId))
          .where(
            and(
              scopes.tenants,
              scopes.support,
              eq(platformSupportSessions.status, 'ACTIVE'),
              gt(platformSupportSessions.expiresAt, new Date()),
              isNull(tenants.deletedAt),
            ),
          )
      : null,
    visible.audit
      ? db
          .select({
            id: platformAuditLogs.id,
            action: platformAuditLogs.action,
            actorName: sql<
              string | null
            >`coalesce(${platformAuditLogs.actorName}, ${platformStaff.displayName})`,
            actorEmail: sql<
              string | null
            >`coalesce(${platformAuditLogs.actorEmail}, ${platformStaff.email})`,
            targetType: platformAuditLogs.targetType,
            targetId: platformAuditLogs.targetId,
            createdAt: platformAuditLogs.createdAt,
          })
          .from(platformAuditLogs)
          .leftJoin(platformStaff, eq(platformStaff.id, platformAuditLogs.actorStaffId))
          .where(scopes.audit)
          .orderBy(desc(platformAuditLogs.createdAt), desc(platformAuditLogs.id))
          .limit(6)
      : null,
    visible.database
      ? db
          .select({
            id: tenantDbOperations.id,
            tenantId: tenantDbOperations.tenantId,
            kind: tenantDbOperations.kind,
            status: tenantDbOperations.status,
            createdAt: tenantDbOperations.createdAt,
            finishedAt: tenantDbOperations.finishedAt,
          })
          .from(tenantDbOperations)
          .innerJoin(tenants, eq(tenants.id, tenantDbOperations.tenantId))
          .where(and(scopes.tenants, scopes.database, isNull(tenants.deletedAt)))
          .orderBy(desc(tenantDbOperations.createdAt), desc(tenantDbOperations.id))
          .limit(6)
      : null,
  ]);
  return {
    workspaces: {
      total: workspaces.reduce((sum, row) => sum + row.count, 0),
      byStatus: Object.fromEntries(workspaces.map((row) => [row.status, row.count])),
    },
    staff: staff
      ? {
          total: staff.reduce((sum, row) => sum + row.count, 0),
          active: staff.find((row) => row.status === 'ACTIVE')?.count ?? 0,
        }
      : null,
    plans: planCounts
      ? {
          total: planCounts.reduce((sum, row) => sum + row.count, 0),
          active: planCounts.find((row) => row.active)?.count ?? 0,
        }
      : null,
    activeSupportSessions: support?.[0]?.count ?? (visible.support ? 0 : null),
    recentAuditEvents: audit,
    recentDatabaseOperations: operations,
    generatedAt: new Date().toISOString(),
  };
}
