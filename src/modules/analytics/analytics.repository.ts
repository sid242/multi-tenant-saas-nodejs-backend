import { and, desc, eq, getTableColumns, gte, isNotNull, isNull, lte, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import * as schema from '@/db/schema';
import {
  activityFeed,
  files,
  platformMetricsDaily,
  reportDefinitions,
  reportRuns,
  tenants,
  usageDaily,
  usageEvents,
  users,
  whatsAppMessages,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { assertTenantScope, tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import {
  enforceProposedResource,
  resourcePolicyWhere,
} from '@/modules/access/pbac/context/pbac.resource-scope';
import { filePolicyWhere } from '@/modules/files/files.policy';
import { messageParentScope } from '@/modules/whatsapp/repositories/whatsapp-message.repository';

import {
  reportActionColumns,
  reportAuthorizationVersion,
  reportDownloadColumns,
} from './reports.policy';

// -----------------------------------------------------------------------------
// Usage Metering
// -----------------------------------------------------------------------------

/**
 * Inserts usage event.
 */
export async function insertUsageEvent(data: {
  tenantId: string;
  meter: string;
  quantity: number;
  unit?: string;
  occurredAt?: Date;
  actorMemberId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  idempotencyKey?: string | null;
}) {
  await enforceProposedResource('usage', { ...data, unit: data.unit ?? 'count' });
  const [created] = await tenantDb()
    .insert(usageEvents)
    .values({
      tenantId: data.tenantId,
      meter: data.meter,
      quantity: data.quantity,
      unit: data.unit ?? 'count',
      occurredAt: data.occurredAt ?? new Date(),
      actorMemberId: data.actorMemberId ?? null,
      resourceType: data.resourceType ?? null,
      resourceId: data.resourceId ?? null,
      idempotencyKey: data.idempotencyKey ?? null,
    })
    .onConflictDoNothing({ target: usageEvents.idempotencyKey })
    .returning();

  return created ?? null;
}

/**
 * Upserts usage daily.
 */
export async function upsertUsageDaily(data: {
  tenantId: string;
  meter: string;
  date: string; // 'YYYY-MM-DD'
  quantity: number;
  unit?: string;
}) {
  const [row] = await tenantDb()
    .insert(usageDaily)
    .values({
      tenantId: data.tenantId,
      meter: data.meter,
      date: data.date,
      quantity: data.quantity,
      unit: data.unit ?? 'count',
    })
    .onConflictDoUpdate({
      target: [usageDaily.tenantId, usageDaily.meter, usageDaily.date],
      set: {
        quantity: sql`${usageDaily.quantity} + ${data.quantity}`,
        updatedAt: new Date(),
      },
    })
    .returning();

  return row;
}

/**
 * Retrieves daily usage rollup.
 */
export async function getDailyUsageRollup(
  tenantId: string,
  from?: string,
  to?: string,
  meter?: string,
) {
  const conditions = [eq(usageDaily.tenantId, tenantId)];

  if (from) conditions.push(gte(usageDaily.date, from));
  if (to) conditions.push(lte(usageDaily.date, to));
  if (meter) conditions.push(eq(usageDaily.meter, meter));

  return tenantDb()
    .select()
    .from(usageDaily)
    .where(
      and(...conditions, await resourcePolicyWhere(tenantId, 'usage', getTableColumns(usageDaily))),
    )
    .orderBy(desc(usageDaily.date));
}

// -----------------------------------------------------------------------------
// Activity Feed
// -----------------------------------------------------------------------------

/**
 * Inserts activity feed item.
 */
export async function insertActivityFeedItem(data: {
  tenantId: string;
  actorId?: string | null;
  actorName?: string | null;
  actorAvatarUrl?: string | null;
  verb: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  const scope = await memberOrgDefaults(data.tenantId, data.actorId ?? undefined, tenantDb());
  const [item] = await tenantDb()
    .insert(activityFeed)
    .values({
      tenantId: data.tenantId,
      actorId: data.actorId ?? null,
      actorMemberId: await resolveActorMemberId(data.tenantId, data.actorId, tenantDb()),
      ...scope,
      actorName: data.actorName ?? null,
      actorAvatarUrl: data.actorAvatarUrl ?? null,
      verb: data.verb,
      entityType: data.entityType,
      entityId: data.entityId ?? null,
      summary: data.summary,
      metadata: data.metadata ?? {},
    })
    .returning();

  return item;
}

/**
 * Retrieves activity feed.
 */
export async function getActivityFeed(
  tenantId: string,
  options?: { limit?: number; cursor?: string; entityType?: string },
) {
  const limit = options?.limit ?? 20;
  const conditions = [eq(activityFeed.tenantId, tenantId)];

  if (options?.entityType) {
    conditions.push(eq(activityFeed.entityType, options.entityType));
  }

  if (options?.cursor) {
    conditions.push(sql`${activityFeed.createdAt} < ${new Date(options.cursor)}`);
  }

  return tenantDb()
    .select()
    .from(activityFeed)
    .where(
      and(
        ...conditions,
        await resourcePolicyWhere(tenantId, 'activity', getTableColumns(activityFeed)),
      ),
    )
    .orderBy(desc(activityFeed.createdAt))
    .limit(limit);
}

// -----------------------------------------------------------------------------
// Report Definitions & Runs
// -----------------------------------------------------------------------------

/**
 * Creates report definition.
 */
export async function createReportDefinition(data: {
  tenantId: string;
  name: string;
  type: string;
  filters?: Record<string, unknown>;
  columns?: string[];
  format?: 'CSV' | 'JSON';
  schedule?: string | null;
  recipients?: string[];
  createdBy?: string | null;
  departmentId?: string | null;
  shiftId?: string | null;
}) {
  assertTenantScope(data.tenantId);
  const executor = tenantDb();
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdBy, executor);
  const defaults = await memberOrgDefaults(data.tenantId, data.createdBy ?? undefined, executor);
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, executor);
  await enforceProposedResource('reports', { ...data, ...scope, createdByMemberId });
  const [definition] = await executor
    .insert(reportDefinitions)
    .values({
      tenantId: data.tenantId,
      name: data.name,
      type: data.type,
      filters: data.filters ?? {},
      columns: data.columns ?? [],
      format: data.format ?? 'CSV',
      schedule: data.schedule ?? null,
      recipients: data.recipients ?? [],
      createdBy: data.createdBy ?? null,
      createdByMemberId,
      ...scope,
    })
    .returning();

  return definition;
}

/**
 * Lists report definitions.
 */
export async function listReportDefinitions(tenantId: string) {
  return tenantDb()
    .select({ ...getTableColumns(reportDefinitions), ...(await reportActionColumns(tenantId)) })
    .from(reportDefinitions)
    .where(
      and(
        eq(reportDefinitions.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'reports', getTableColumns(reportDefinitions)),
      ),
    )
    .orderBy(desc(reportDefinitions.createdAt));
}

/**
 * Retrieves report definition by id.
 */
export async function getReportDefinitionById(id: string, tenantId: string) {
  const [def] = await tenantDb()
    .select()
    .from(reportDefinitions)
    .where(
      and(
        eq(reportDefinitions.id, id),
        eq(reportDefinitions.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'reports', getTableColumns(reportDefinitions)),
      ),
    )
    .limit(1);

  return def ?? null;
}

/**
 * Creates report run.
 */
export async function createReportRun(data: {
  tenantId: string;
  definitionId: string;
  status?: string;
  requestedByUserId?: string;
}) {
  const requestedByMemberId = await resolveActorMemberId(
    data.tenantId,
    data.requestedByUserId,
    tenantDb(),
  );
  const [run] = await tenantDb()
    .insert(reportRuns)
    .values({
      tenantId: data.tenantId,
      definitionId: data.definitionId,
      status: data.status ?? 'PENDING',
      requestedByMemberId,
      authorizationVersion: data.requestedByUserId
        ? await reportAuthorizationVersion(data.tenantId)
        : null,
      startedAt: new Date(),
    })
    .returning();

  return run;
}

/**
 * Updates report run.
 */
export async function updateReportRun(
  id: string,
  tenantId: string,
  data: Partial<typeof reportRuns.$inferInsert>,
) {
  const [updated] = await tenantDb()
    .update(reportRuns)
    .set(data)
    .where(and(eq(reportRuns.id, id), eq(reportRuns.tenantId, tenantId)))
    .returning();

  return updated;
}

/**
 * Lists report runs.
 */
export async function listReportRuns(tenantId: string, definitionId?: string) {
  const conditions = [eq(reportRuns.tenantId, tenantId)];
  if (definitionId) conditions.push(eq(reportRuns.definitionId, definitionId));
  const publicColumns = {
    id: reportRuns.id,
    tenantId: reportRuns.tenantId,
    definitionId: reportRuns.definitionId,
    requestedByMemberId: reportRuns.requestedByMemberId,
    status: reportRuns.status,
    rowCount: reportRuns.rowCount,
    fileSizeBytes: reportRuns.fileSizeBytes,
    startedAt: reportRuns.startedAt,
    finishedAt: reportRuns.finishedAt,
    error: reportRuns.error,
    createdAt: reportRuns.createdAt,
  };

  return tenantDb()
    .select({ ...publicColumns, ...(await reportDownloadColumns(tenantId)) })
    .from(reportRuns)
    .innerJoin(
      reportDefinitions,
      and(
        eq(reportDefinitions.id, reportRuns.definitionId),
        eq(reportDefinitions.tenantId, reportRuns.tenantId),
      ),
    )
    .where(
      and(
        ...conditions,
        await resourcePolicyWhere(tenantId, 'reports', getTableColumns(reportDefinitions)),
      ),
    )
    .orderBy(desc(reportRuns.createdAt))
    .limit(50);
}

/**
 * Lists report file rows.
 */
export async function listReportFileRows(tenantId: string) {
  return tenantDb()
    .select({
      id: files.id,
      filename: files.filename,
      contentType: files.contentType,
      size: files.size,
      status: files.status,
      createdAt: files.createdAt,
    })
    .from(files)
    .where(
      and(eq(files.tenantId, tenantId), isNull(files.deletedAt), await filePolicyWhere(tenantId)),
    )
    .limit(1000);
}

// -----------------------------------------------------------------------------
// Analytics Aggregates (DAU/WAU/MAU, Logins, Role Distribution, Security)
// -----------------------------------------------------------------------------

/**
 * Retrieves active member counts.
 */
export async function getActiveMemberCounts(tenantId: string) {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 3600 * 1000);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const monthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

  const [dauRes] = await tenantDb()
    .select({ count: sql<number>`count(distinct ${schema.tenantMembers.id})::int` })
    .from(schema.tenantMembers)
    .where(
      and(
        eq(schema.tenantMembers.tenantId, tenantId),
        eq(schema.tenantMembers.status, 'ACTIVE'),
        gte(schema.tenantMembers.lastLoginAt, dayAgo),
      ),
    );

  const [wauRes] = await tenantDb()
    .select({ count: sql<number>`count(distinct ${schema.tenantMembers.id})::int` })
    .from(schema.tenantMembers)
    .where(
      and(
        eq(schema.tenantMembers.tenantId, tenantId),
        eq(schema.tenantMembers.status, 'ACTIVE'),
        gte(schema.tenantMembers.lastLoginAt, weekAgo),
      ),
    );

  const [mauRes] = await tenantDb()
    .select({ count: sql<number>`count(distinct ${schema.tenantMembers.id})::int` })
    .from(schema.tenantMembers)
    .where(
      and(
        eq(schema.tenantMembers.tenantId, tenantId),
        eq(schema.tenantMembers.status, 'ACTIVE'),
        gte(schema.tenantMembers.lastLoginAt, monthAgo),
      ),
    );

  const [totalRes] = await tenantDb()
    .select({ count: sql<number>`count(distinct ${schema.tenantMembers.id})::int` })
    .from(schema.tenantMembers)
    .where(
      and(eq(schema.tenantMembers.tenantId, tenantId), eq(schema.tenantMembers.status, 'ACTIVE')),
    );

  return {
    dau: Number(dauRes?.count ?? 0),
    wau: Number(wauRes?.count ?? 0),
    mau: Number(mauRes?.count ?? 0),
    totalActiveMembers: Number(totalRes?.count ?? 0),
  };
}

/**
 * Retrieves logins by day.
 */
export async function getLoginsByDay(tenantId: string, daysAgo = 30) {
  const cutoff = new Date(Date.now() - daysAgo * 24 * 3600 * 1000);

  const rows = await db
    .select({
      date: sql<string>`to_char(${schema.userLoginEvents.createdAt}, 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
    })
    .from(schema.userLoginEvents)
    .where(
      and(
        eq(schema.userLoginEvents.tenantId, tenantId),
        gte(schema.userLoginEvents.createdAt, cutoff),
        eq(schema.userLoginEvents.result, 'SUCCESS'),
      ),
    )
    .groupBy(sql`to_char(${schema.userLoginEvents.createdAt}, 'YYYY-MM-DD')`)
    .orderBy(sql`to_char(${schema.userLoginEvents.createdAt}, 'YYYY-MM-DD')`);

  return rows.map((r) => ({ date: r.date, count: Number(r.count) }));
}

export async function getDailyActiveMembers(tenantId: string, start: Date) {
  const { userLoginEvents } = schema;
  const day = sql<string>`to_char(${userLoginEvents.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  return db
    .select({ date: day, count: sql<number>`count(distinct ${userLoginEvents.userId})::int` })
    .from(userLoginEvents)
    .where(
      and(
        eq(userLoginEvents.tenantId, tenantId),
        eq(userLoginEvents.result, 'SUCCESS'),
        gte(userLoginEvents.createdAt, start),
      ),
    )
    .groupBy(day);
}

export async function getDailyFiles(tenantId: string, start: Date) {
  const day = sql<string>`to_char(${files.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  return tenantDb()
    .select({ date: day, count: sql<number>`count(*)::int` })
    .from(files)
    .where(
      and(
        eq(files.tenantId, tenantId),
        eq(files.status, 'UPLOADED'),
        isNull(files.deletedAt),
        gte(files.createdAt, start),
        await filePolicyWhere(tenantId),
      ),
    )
    .groupBy(day);
}

export async function getDailyWhatsAppMessages(tenantId: string, start: Date) {
  const day = sql<string>`to_char(${whatsAppMessages.sentAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  return tenantDb()
    .select({ date: day, count: sql<number>`count(*)::int` })
    .from(whatsAppMessages)
    .where(
      and(
        eq(whatsAppMessages.tenantId, tenantId),
        eq(whatsAppMessages.direction, 'OUTBOUND'),
        gte(whatsAppMessages.sentAt, start),
        await messageParentScope(tenantId),
      ),
    )
    .groupBy(day);
}

/**
 * Retrieves role distribution.
 */
export async function getRoleDistribution(tenantId: string) {
  const rows = await tenantDb()
    .select({
      roleName: schema.roles.name,
      count: sql<number>`count(distinct ${schema.tenantMemberRoles.memberId})::int`,
    })
    .from(schema.roles)
    .leftJoin(schema.tenantMemberRoles, eq(schema.roles.id, schema.tenantMemberRoles.roleId))
    .where(eq(schema.roles.tenantId, tenantId))
    .groupBy(schema.roles.name);

  return rows.map((r) => ({ roleName: r.roleName, count: Number(r.count) }));
}

/**
 * Retrieves storage stats.
 */
export async function getStorageStats(tenantId: string) {
  const conditions = and(
    eq(files.tenantId, tenantId),
    eq(files.status, 'UPLOADED'),
    isNull(files.deletedAt),
    await filePolicyWhere(tenantId),
  );
  const [res] = await tenantDb()
    .select({
      totalBytes: sql<number>`coalesce(sum(${files.size}), 0)::bigint`,
      fileCount: sql<number>`count(*)::int`,
    })
    .from(files)
    .where(conditions);

  // Top mime types
  const types = await tenantDb()
    .select({
      contentType: files.contentType,
      count: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${files.size}), 0)::bigint`,
    })
    .from(files)
    .where(conditions)
    .groupBy(files.contentType)
    .orderBy(desc(sql`count(*)`))
    .limit(5);

  return {
    totalBytes: Number(res?.totalBytes ?? 0),
    fileCount: Number(res?.fileCount ?? 0),
    topFileTypes: types.map((t) => ({
      contentType: t.contentType,
      count: Number(t.count),
      bytes: Number(t.bytes),
    })),
  };
}

/**
 * Retrieves invite stats.
 */
export async function getInviteStats(tenantId: string) {
  const [totalRes] = await tenantDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.tenantInvitations)
    .where(eq(schema.tenantInvitations.tenantId, tenantId));

  const [acceptedRes] = await tenantDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.tenantInvitations)
    .where(
      and(
        eq(schema.tenantInvitations.tenantId, tenantId),
        isNotNull(schema.tenantInvitations.acceptedAt),
      ),
    );

  const total = Number(totalRes?.count ?? 0);
  const accepted = Number(acceptedRes?.count ?? 0);
  const acceptanceRate = total > 0 ? Math.round((accepted / total) * 100) : 0;

  return {
    totalInvitesSent: total,
    acceptedInvites: accepted,
    acceptanceRatePercent: acceptanceRate,
  };
}

/**
 * Retrieves security posture.
 */
export async function getSecurityPosture(tenantId: string) {
  // Total members
  const memberRows = await tenantDb()
    .select({
      memberId: schema.tenantMembers.id,
      userId: schema.tenantMembers.userId,
      twoFactorEnabled: isNotNull(users.twoFactorEnabledAt),
      lastLoginAt: schema.tenantMembers.lastLoginAt,
    })
    .from(schema.tenantMembers)
    .innerJoin(users, eq(schema.tenantMembers.userId, users.id))
    .where(
      and(eq(schema.tenantMembers.tenantId, tenantId), eq(schema.tenantMembers.status, 'ACTIVE')),
    );

  const total = memberRows.length;
  const mfaCount = memberRows.filter((m) => m.twoFactorEnabled).length;
  const mfaAdoptionPercent = total > 0 ? Math.round((mfaCount / total) * 100) : 0;

  // Stale accounts (no login in 90 days)
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 3600 * 1000);
  const staleCount = memberRows.filter(
    (m) => !m.lastLoginAt || new Date(m.lastLoginAt) < ninetyDaysAgo,
  ).length;

  // Check SSO config
  const [ssoConfig] = await tenantDb()
    .select({ id: schema.tenantSsoConfigs.id, status: schema.tenantSsoConfigs.status })
    .from(schema.tenantSsoConfigs)
    .where(eq(schema.tenantSsoConfigs.tenantId, tenantId))
    .limit(1);

  return {
    totalMembers: total,
    mfaEnabledMembers: mfaCount,
    mfaAdoptionPercent,
    staleAccountsCount: staleCount,
    ssoEnabled: ssoConfig?.status === 'ACTIVE',
  };
}

// -----------------------------------------------------------------------------
// Platform Executive Metrics
// -----------------------------------------------------------------------------

/** Retrieves platform overview KPIs. */
export async function getPlatformOverviewKPIs() {
  const [tenantCounts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(case when status = 'ACTIVE' then 1 end)::int`,
      suspended: sql<number>`count(case when status = 'SUSPENDED' then 1 end)::int`,
    })
    .from(tenants)
    .where(isNull(tenants.deletedAt));

  // Plan distribution
  const plansDist = await db
    .select({
      plan: tenants.plan,
      count: sql<number>`count(*)::int`,
    })
    .from(tenants)
    .where(isNull(tenants.deletedAt))
    .groupBy(tenants.plan);

  // Storage total across platform
  const [storageRes] = await db
    .select({
      totalStorageBytes: sql<number>`coalesce(sum(${files.size}), 0)::bigint`,
      totalFiles: sql<number>`count(*)::int`,
    })
    .from(files)
    .where(eq(files.status, 'UPLOADED'));

  // Database mode distribution
  const dbDist = await db
    .select({
      databaseMode: tenants.databaseMode,
      count: sql<number>`count(*)::int`,
    })
    .from(tenants)
    .where(isNull(tenants.deletedAt))
    .groupBy(tenants.databaseMode);

  return {
    totalTenants: Number(tenantCounts?.total ?? 0),
    activeTenants: Number(tenantCounts?.active ?? 0),
    suspendedTenants: Number(tenantCounts?.suspended ?? 0),
    totalStorageBytes: Number(storageRes?.totalStorageBytes ?? 0),
    totalFiles: Number(storageRes?.totalFiles ?? 0),
    planDistribution: plansDist.map((p) => ({ plan: p.plan, count: Number(p.count) })),
    databaseModeDistribution: dbDist.map((d) => ({
      mode: d.databaseMode,
      count: Number(d.count),
    })),
  };
}

/**
 * Lists platform daily metrics.
 */
export async function listPlatformDailyMetrics(limitDays = 30) {
  return db
    .select()
    .from(platformMetricsDaily)
    .orderBy(desc(platformMetricsDaily.date))
    .limit(limitDays);
}
