import { NextFunction, Request, Response } from 'express';

import { logger } from '@/config/logger';
import { getClientIp } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { buildActorContext } from '@/modules/access/pbac/context/actor-context.service';
import { requireAppliedPolicyScope } from '@/modules/access/pbac/context/pbac.scope';
import { ActorContext, PolicyEvaluationContext } from '@/modules/access/pbac/engine/pbac.types';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import type {
  PolicyActionName,
  PolicyResourceName,
} from '@/modules/access/pbac/registry/pbac.registry';
import { createAuditLog } from '@/modules/audit/audit.repository';
import * as platformRepo from '@/modules/platform/platform.repository';

export interface RequirePolicyOptions {
  resource: PolicyResourceName;
  action: PolicyActionName;
  getTargetResource?: (
    req: Request,
  ) => Promise<Record<string, unknown> | null> | Record<string, unknown> | null;
}

/**
 * Express middleware that enforces Policy-Based Access Control (PBAC).
 *
 * For single-record operations (read by ID, update, delete):
 *   Pass `getTargetResource: (req) => fetchResource(req.params.id)` to evaluate
 *   record-level conditions (e.g. `resource.assignedMemberId == actor.memberId`).
 *
 * For multi-record operations (list queries):
 *   Omit `getTargetResource`. The middleware populates `req.actorContext`. The controller/service
 *   then compiles a SQL WHERE clause via `pbacService.compileQueryScope(...)` for database-level scoping.
 */
export function requirePolicy(options: RequirePolicyOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.tenant) {
        throw AppError.unauthorized('Tenant context is required for policy evaluation');
      }

      // Built-in OWNER role bypasses fine-grained PBAC
      if (!req.isSupportSession && req.membership?.roles?.includes('OWNER')) {
        if (!['read', 'list'].includes(options.action)) {
          await createAuditLog({
            tenantId: req.tenant.id,
            actorUserId: req.user?.id,
            userId: req.user?.id,
            action: `policy.owner_bypass.${options.resource}.${options.action}`,
            entityType: options.resource,
            metadata: { action: options.action, bypass: 'OWNER' },
          });
        }
        return next();
      }

      // Platform support sessions: require FULL_ADMIN for confidential records and write audit log
      if (req.isSupportSession) {
        if (options.getTargetResource) {
          const targetResource = await options.getTargetResource(req);
          if (
            targetResource &&
            Boolean((targetResource as Record<string, unknown>).isConfidential)
          ) {
            if (req.supportSession?.scope !== 'FULL_ADMIN') {
              throw AppError.forbidden(
                'Confidential records cannot be accessed via standard support sessions',
              );
            }
          }
        }

        // Log support session access for audit trail
        await platformRepo.logPlatformAction({
          actorStaffId: req.supportSession?.staffId ?? req.staff?.id ?? 'support',
          action: `support.${options.resource}.${options.action}`,
          targetType: options.resource,
          tenantId: req.tenant.id,
          supportSessionId: req.supportSession?.id,
          metadata: {
            resource: options.resource,
            action: options.action,
            reason: req.supportSession?.reason,
          },
        });

        return next();
      }

      const actorContext: ActorContext = await buildActorContext(req);

      req.actorContext = actorContext;
      if (!options.getTargetResource)
        requireAppliedPolicyScope(req, res, options.resource, options.action);

      if (options.getTargetResource) {
        const targetResource = await options.getTargetResource(req);
        if (!targetResource) {
          throw AppError.notFound(`${options.resource} not found`);
        }

        const evalContext: PolicyEvaluationContext = {
          actor: actorContext,
          resource: targetResource,
          env: {
            currentTime: new Date(),
            ip: getClientIp(req),
          },
        };

        const result = await pbacService.evaluateAccess(
          req.tenant.id,
          req.membership?.roleIds ?? [],
          options.resource,
          options.action,
          evalContext,
        );

        if (!result.allowed) {
          logger.warn(
            {
              tenantId: req.tenant.id,
              userId: req.user?.id,
              memberId: actorContext.memberId,
              resource: options.resource,
              action: options.action,
              traces: result.traces,
              requestId: (req as unknown as { id?: string }).id,
            },
            'PBAC access denied by policy',
          );

          await createAuditLog({
            tenantId: req.tenant.id,
            actorUserId: req.user?.id ?? null,
            userId: req.user?.id ?? null,
            action: 'pbac.access.denied',
            entityType: options.resource,
            result: 'DENIED',
            requestId: (req as unknown as { id?: string }).id ?? null,
            metadata: {
              resource: options.resource,
              action: options.action,
              effect: result.effect,
              memberId: actorContext.memberId,
            },
          }).catch((auditErr: unknown) => {
            logger.warn(
              { err: auditErr, tenantId: req.tenant?.id },
              'Failed to record PBAC denial audit log',
            );
          });

          // Never leak policy traces or internal rules to clients
          throw AppError.forbidden('Access denied by workspace policy');
        }
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
