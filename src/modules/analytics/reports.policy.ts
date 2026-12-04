import { and, getTableColumns, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { cacheRedis } from '@/config/redis';
import { reportDefinitions, reportRuns } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults } from '@/db/tenancy/org-scope';
import { authorizationCacheKey } from '@/lib/authorization-cache';
import { AppError } from '@/lib/errors';
import {
  requireResourcePolicy,
  resourceActionFlag,
  resourceRequest,
} from '@/modules/pbac/pbac.resource-scope';

import { createReportDefinitionDto } from './analytics.dto';
import { getReportDefinitionById } from './analytics.repository';

/**
 * Handles report action columns.
 * @param tenantId - Input parameter.
 */
export async function reportActionColumns(tenantId: string) {
  const columns = getTableColumns(reportDefinitions);
  const permittedTypes = Object.keys(REPORT_SOURCE_PERMISSIONS).filter((type) =>
    hasSourcePermission(type, resourceRequest()?.permissions),
  );
  const sourceAllowed = permittedTypes.length
    ? sql<boolean>`${reportDefinitions.type} IN (${sql.join(
        permittedTypes.map((type) => sql`${type}`),
        sql`, `,
      )})`
    : sql<boolean>`false`;
  return {
    canRun: and(
      sourceAllowed,
      await resourceActionFlag(tenantId, 'reports', 'export', columns, 'reports:run'),
    )!,
  };
}

/**
 * Handles report authorization version.
 * @param tenantId - Input parameter.
 */
export async function reportAuthorizationVersion(tenantId: string) {
  const generation = await authorizationCacheKey(tenantId, 'report-export');
  const actorGeneration = await cacheRedis.get(`pbac:actor_ver:${tenantId}`);
  return `${generation}:${actorGeneration ?? '0'}`;
}

/**
 * Handles report download columns.
 * @param tenantId - Input parameter.
 */
export async function reportDownloadColumns(tenantId: string) {
  const req = resourceRequest();
  if (!req) return { downloadUrl: sql<string | null>`NULL` };
  const { canRun } = await reportActionColumns(tenantId);
  const privileged = req.membership?.roles?.includes('OWNER') || req.isSupportSession;
  const ownership = privileged
    ? sql`true`
    : sql`${reportRuns.requestedByMemberId} = ${req.membership?.id ?? null} AND ${reportRuns.authorizationVersion} = ${await reportAuthorizationVersion(tenantId)}`;
  return {
    downloadUrl: sql<
      string | null
    >`CASE WHEN ${canRun} AND ${ownership} THEN ${reportRuns.downloadUrl} ELSE NULL END`,
  };
}

const REPORT_SOURCE_PERMISSIONS: Record<string, string[]> = {
  MEMBERS: ['members:read'],
  FILES: ['files:read'],
  USAGE: ['usage:read'],
  AUDIT: ['audit:read'],
  BILLING: ['billing:read'],
  SECURITY: ['members:read', 'analytics:read'],
};
function hasSourcePermission(type: string, permissions?: string[]): boolean {
  return Boolean(
    permissions &&
    REPORT_SOURCE_PERMISSIONS[type]?.every(
      (permission) => permissions.includes('*') || permissions.includes(permission),
    ),
  );
}

export const requireReportRead = requireResourcePolicy({ resource: 'reports', action: 'read' });
export const requireReportCreate = requireResourcePolicy({
  resource: 'reports',
  action: 'create',
  getTargetResource: async (req) => {
    const data = createReportDefinitionDto.parse(req.body);
    const scope = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
    return {
      ...data,
      tenantId: req.tenant!.id,
      createdByMemberId: req.membership?.id,
      departmentId: data.departmentId === undefined ? scope.departmentId : data.departmentId,
      shiftId: data.shiftId === undefined ? scope.shiftId : data.shiftId,
    };
  },
});
const target = async (req: Request) => {
  const definition = await getReportDefinitionById(String(req.params.id), req.tenant!.id);
  if (definition && !hasSourcePermission(definition.type, req.permissions))
    throw AppError.forbidden('Missing permission for the report data source');
  return definition;
};
export const requireReportExport = requireResourcePolicy({
  resource: 'reports',
  action: 'export',
  getTargetResource: target,
});
