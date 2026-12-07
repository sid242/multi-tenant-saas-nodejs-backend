import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { Request, Response } from 'express';

import { AppError } from '@/lib/errors';
import type { CompiledScope } from '@/modules/access/pbac/engine/pbac.types';
import { pbacService } from '@/modules/access/pbac/pbac.service';

/** Install before list handlers, so missing policy application cannot leak a body. */
export function requireAppliedPolicyScope(
  req: Request,
  res: Response,
  resource: string,
  action: string,
): void {
  req.policyScopeRequired = { resource, action };
  const json = res.json;
  res.json = function (body: unknown) {
    if (res.statusCode < 400 && !req.policyScopeApplied)
      throw AppError.internal('Policy scope was not applied');
    return json.call(this, body);
  };
}

/**
 * Applies policy scope.
 */
export async function applyPolicyScope(input: {
  req: Request;
  resource: string;
  action: string;
  columns: Record<string, PgColumn | SQL>;
}): Promise<CompiledScope> {
  const { req, resource, action, columns } = input;
  const required = req.policyScopeRequired;
  if (
    !req.tenant ||
    !req.actorContext ||
    !required ||
    required.resource !== resource ||
    required.action !== action
  )
    throw AppError.forbidden('Policy scope context is required');
  const scope = await pbacService.compileQueryScope(
    req.tenant.id,
    req.membership?.roleIds ?? [],
    resource,
    action,
    columns,
    req.actorContext,
  );
  req.policyScopeApplied = true;
  return scope;
}
