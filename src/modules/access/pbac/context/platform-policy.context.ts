import { AsyncLocalStorage } from 'node:async_hooks';
import { and, eq, getTableColumns, isNull, sql, type SQL } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { db } from '@/config/db';
import type { Policy } from '@/db/schema/access/policies';
import { AppError } from '@/lib/errors';
import { compilePoliciesToSqlScope } from '@/modules/access/pbac/engine/pbac.compiler';
import {
  evaluatePlatformPolicies,
  getPlatformPolicies,
} from '@/modules/access/pbac/platform-policy.service';
import {
  arePlatformPolicyConditionsValid,
  PLATFORM_POLICY_TABLES,
} from '@/modules/access/pbac/registry/platform-pbac.registry';

interface PlatformPolicyContext {
  resource: string;
  policies: Policy[];
  staffId: string;
  applied: boolean;
}
const storage = new AsyncLocalStorage<PlatformPolicyContext>();

/** Repositories apply this to both data and count queries before pagination. */
export function platformPolicyWhere(resource: string): SQL | undefined {
  const context = storage.getStore();
  if (!context || context.resource !== resource) return undefined;
  const target = PLATFORM_POLICY_TABLES[resource];
  if (!target) throw AppError.forbidden('Unsupported platform policy resource');
  const scope = compilePoliciesToSqlScope(
    context.policies,
    getTableColumns(target.table),
    { userId: context.staffId, roleKeys: [] },
    arePlatformPolicyConditionsValid,
  );
  context.applied = true;
  return scope.sqlClause ?? sql`false`;
}

async function loadPlatformPolicyTarget(
  resource: string,
  targetTable: (typeof PLATFORM_POLICY_TABLES)[string]['table'],
  targetId: string,
): Promise<Record<string, unknown> | null> {
  const columns = getTableColumns(targetTable);
  if (!columns.id) return null;
  const filters = [eq(columns.id, targetId)];
  if (columns.deletedAt) filters.push(isNull(columns.deletedAt));
  if (resource === 'platform_groups' && columns.scope) filters.push(eq(columns.scope, 'PLATFORM'));
  const [record] = await db
    .select()
    .from(targetTable)
    .where(and(...filters))
    .limit(1);
  return (record as Record<string, unknown> | undefined) ?? null;
}

async function enforcePlatformReadScopeFallback(
  staffId: string,
  roleId: string,
  resource: string | undefined,
  action: string | undefined,
  target: (typeof PLATFORM_POLICY_TABLES)[string] | undefined,
  parts: string[],
): Promise<boolean> {
  if (!resource || action === 'read' || !target || parts[0] !== target.path) return true;
  const targetUuid = z.string().uuid().safeParse(parts[1]);
  if (!targetUuid.success) return true;
  const readPolicies = await getPlatformPolicies(staffId, roleId, `${resource}:read`);
  if (readPolicies.length === 0) return true;
  const record = await loadPlatformPolicyTarget(resource, target.table, targetUuid.data);
  return Boolean(record && evaluatePlatformPolicies(readPolicies, staffId, record));
}

/** Conditional policies cannot reach a handler without a trusted target or an enforced SQL scope. */
export async function authorizePlatformPolicy(
  req: Request,
  res: Response,
  permission: string,
  proceed: () => void,
): Promise<boolean> {
  if (!req.staff) return false;
  const policies = await getPlatformPolicies(req.staff.id, req.staff.roleId, permission);
  const [resource, action] = permission.split(':');
  const target = resource ? PLATFORM_POLICY_TABLES[resource] : undefined;
  const parts = req.path.split('/').filter(Boolean);
  if (policies.length === 0) {
    const allowed = await enforcePlatformReadScopeFallback(
      req.staff.id,
      req.staff.roleId,
      resource,
      action,
      target,
      parts,
    );
    if (!allowed) return false;
    proceed();
    return true;
  }
  const conditional = policies.some(
    (policy) =>
      !policy.conditions ||
      typeof policy.conditions !== 'object' ||
      !('always' in policy.conditions),
  );
  if (!conditional) {
    if (!evaluatePlatformPolicies(policies, req.staff.id)) return false;
    proceed();
    return true;
  }
  if (!resource || !target || parts[0] !== target.path) return false;
  if (parts.length === 1 && req.method === 'GET') {
    const context: PlatformPolicyContext = {
      resource,
      policies,
      staffId: req.staff.id,
      applied: false,
    };
    const originalJson = res.json;
    res.json = function (body: unknown) {
      if (res.statusCode < 400 && !context.applied)
        throw AppError.forbidden('Platform policy scope was not applied');
      return originalJson.call(this, body);
    };
    storage.run(context, proceed);
    return true;
  }
  const id = z.string().uuid().safeParse(parts[1]);
  if (!id.success) return false; // Creation and aggregate operations have no existing record.
  const record = await loadPlatformPolicyTarget(resource, target.table, id.data);
  if (!record || !evaluatePlatformPolicies(policies, req.staff.id, record)) return false;
  if (!['GET', 'HEAD'].includes(req.method)) {
    const body: unknown = req.body;
    const patch = typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {};
    const proposed: Record<string, unknown> = { ...record, ...patch, id: id.data };
    if (parts[2] === 'suspend') proposed.status = 'SUSPENDED';
    if (['activate', 'retry-provisioning'].includes(parts[2] ?? '')) proposed.status = 'ACTIVE';
    if (parts[2] === 'close') proposed.status = 'DEACTIVATED';
    if (!evaluatePlatformPolicies(policies, req.staff.id, proposed)) return false;
  }
  proceed();
  return true;
}
