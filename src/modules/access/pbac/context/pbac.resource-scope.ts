import { AsyncLocalStorage } from 'node:async_hooks';
import { sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { Request, RequestHandler } from 'express';

import { currentTenantCtx, runWithTenantDb } from '@/db/tenancy/context';
import { getClientIp } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { buildActorContext } from '@/modules/access/pbac/context/actor-context.service';
import {
  requirePolicy,
  type RequirePolicyOptions,
} from '@/modules/access/pbac/context/pbac.middleware';
import { applyPolicyScope } from '@/modules/access/pbac/context/pbac.scope';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import type {
  PolicyActionName,
  PolicyResourceName,
} from '@/modules/access/pbac/registry/pbac.registry';

import { policyEnvironment, runWithPolicyEnvironment } from './policy-environment';

const storage = new AsyncLocalStorage<{ req: Request; resource: string; action: string }>();

/** Handles resource request. */
export function resourceRequest(): Request | undefined {
  return storage.getStore()?.req;
}

/** Multi-resource read surfaces compile each resource independently with this actor. */
export const requirePolicyReadContext: RequestHandler = async (req, _res, next) => {
  try {
    if (!req.tenant) return next();
    if (!req.membership?.roles?.includes('OWNER') && !req.isSupportSession)
      req.actorContext = await buildActorContext(req);
    runWithPolicyEnvironment({ currentTime: new Date(), ip: getClientIp(req) }, () =>
      storage.run({ req, resource: '*', action: 'read' }, next),
    );
  } catch (error) {
    next(error);
  }
};

/** Keep request policy context out of DTOs, worker jobs and caller-controlled payloads. */
export function requireResourcePolicy(options: RequirePolicyOptions): RequestHandler {
  return (req, res, next) =>
    runWithPolicyEnvironment({ currentTime: new Date(), ip: getClientIp(req) }, () =>
      requirePolicy(options)(req, res, (error) => {
        if (error) return next(error);
        return storage.run({ req, resource: options.resource, action: options.action }, next);
      }),
    );
}

async function resolveScopedPolicy(
  tenantId: string,
  resource: string,
  columns: Record<string, PgColumn | SQL>,
  actionOverride?: string,
): Promise<{
  bypassed: boolean;
  hasDenyAll: boolean;
  hasUnconditionalAllow: boolean;
  sqlClause?: SQL;
}> {
  const current = storage.getStore();
  if (!current) return { bypassed: true, hasDenyAll: false, hasUnconditionalAllow: true };
  const { req } = current;
  const action = actionOverride ?? (current.resource === resource ? current.action : 'read');
  if (req.tenant?.id !== tenantId) throw AppError.forbidden('Policy resource context mismatch');
  if (req.membership?.roles?.includes('OWNER') || req.isSupportSession) {
    return { bypassed: true, hasDenyAll: false, hasUnconditionalAllow: true };
  }
  if (!req.actorContext) throw AppError.forbidden('Policy actor is required');
  const scope =
    req.policyScopeRequired?.resource === resource && req.policyScopeRequired.action === action
      ? await applyPolicyScope({ req, resource, action, columns })
      : await pbacService.compileQueryScope(
          tenantId,
          req.membership?.roleIds ?? [],
          resource,
          action,
          columns,
          req.actorContext,
        );
  return { bypassed: false, ...scope };
}

function isScopeDenied(scope: {
  hasDenyAll: boolean;
  hasUnconditionalAllow: boolean;
  sqlClause?: SQL;
}): boolean {
  return scope.hasDenyAll || (!scope.hasUnconditionalAllow && !scope.sqlClause);
}

/** Worker/internal calls have no HTTP policy context; HTTP routes must install requireResourcePolicy. */
export async function resourcePolicyWhere(
  tenantId: string,
  resource: string,
  columns: Record<string, PgColumn | SQL>,
  actionOverride?: 'read',
): Promise<SQL | undefined> {
  const scope = await resolveScopedPolicy(tenantId, resource, columns, actionOverride);
  if (scope.bypassed) return undefined;
  return isScopeDenied(scope) ? sql`false` : scope.sqlClause;
}

/** Rejects non-list entrypoints (SSE streams, standalone exports) when zero allow policies apply. */
export async function assertResourcePolicyGranted(
  tenantId: string,
  resource: string,
  columns: Record<string, PgColumn | SQL>,
  actionOverride?: string,
): Promise<void> {
  const scope = await resolveScopedPolicy(tenantId, resource, columns, actionOverride);
  if (scope.bypassed) return;
  if (isScopeDenied(scope)) {
    throw AppError.forbidden('Access denied by workspace policy');
  }
}

/** Project per-record actions in SQL; read scope alone must not expose mutation controls. */
export async function resourceActionFlag(
  tenantId: string,
  resource: string,
  action: string,
  columns: Record<string, PgColumn | SQL>,
  permission?: string,
): Promise<SQL<boolean>> {
  const current = storage.getStore();
  if (!current) return sql<boolean>`false`;
  const req = current.req;
  if (req.tenant?.id !== tenantId) throw AppError.forbidden('Policy tenant context mismatch');
  if (permission && !req.permissions?.includes('*') && !req.permissions?.includes(permission))
    return sql<boolean>`false`;
  if (req.membership?.roles?.includes('OWNER') || req.isSupportSession) return sql<boolean>`true`;
  if (!req.actorContext) return sql<boolean>`false`;
  const scope = await pbacService.compileQueryScope(
    tenantId,
    req.membership?.roleIds ?? [],
    resource,
    action,
    columns,
    req.actorContext,
  );
  if (scope.hasDenyAll || (!scope.hasUnconditionalAllow && !scope.sqlClause))
    return sql<boolean>`false`;
  return scope.sqlClause
    ? sql<boolean>`CASE WHEN ${scope.sqlClause} THEN true ELSE false END`
    : sql<boolean>`true`;
}

/**
 * Enforces proposed resource.
 */
export async function enforceProposedResource(
  resource: string,
  record: Record<string, unknown>,
): Promise<void> {
  const current = storage.getStore();
  if (!current) return;
  const { req, action } = current;
  if (current.resource !== resource || record.tenantId !== req.tenant?.id)
    throw AppError.forbidden('Policy resource context mismatch');
  if (req.membership?.roles?.includes('OWNER') || req.isSupportSession) return;
  if (!req.actorContext || !req.tenant) throw AppError.forbidden('Policy actor is required');
  const decision = await pbacService.evaluateAccess(
    req.tenant.id,
    req.membership?.roleIds ?? [],
    resource,
    action,
    {
      actor: req.actorContext,
      resource: record,
      env: { currentTime: new Date() },
    },
  );
  if (!decision.allowed) throw AppError.forbidden('Proposed change violates workspace policy');
}

/**
 * Handles bind resource policy.
 */
export function bindResourcePolicy<T extends unknown[], R>(
  fn: (...args: T) => R,
): (...args: T) => R {
  const current = storage.getStore();
  const tenant = currentTenantCtx();
  const environment = policyEnvironment();
  return (...args) => {
    const invoke = () =>
      runWithPolicyEnvironment(environment, () =>
        current ? storage.run(current, () => fn(...args)) : fn(...args),
      );
    return tenant
      ? runWithTenantDb({ ...tenant, tx: undefined, scopedDb: undefined }, invoke)
      : invoke();
  };
}

/** Nested writes keep their own action/RBAC checks and the normal bypass audit trail. */
export async function enforceRelatedResourceAction(
  resource: PolicyResourceName,
  action: PolicyActionName,
  permission: string,
  record: Record<string, unknown>,
): Promise<void> {
  const req = resourceRequest();
  if (!req) return;
  if (record.tenantId !== req.tenant?.id)
    throw AppError.forbidden('Policy resource context mismatch');
  if (!req.permissions?.includes('*') && !req.permissions?.includes(permission))
    throw AppError.forbidden('Required permission is missing');
  if (!req.res) throw AppError.forbidden('Policy response context is required');
  await new Promise<void>((resolve, reject) => {
    void requirePolicy({ resource, action, getTargetResource: () => record })(
      req,
      req.res!,
      (error) => (error ? reject(error) : resolve()),
    );
  });
}
