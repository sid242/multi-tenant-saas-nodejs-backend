import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import { buildActorContext } from '@/modules/access/pbac/context/actor-context.service';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import { PBAC_REGISTRY } from '@/modules/access/pbac/registry/pbac.registry';
import * as rbacService from '@/modules/access/rbac/rbac.service';

export type PbacCapabilityLevel =
  boolean | 'ALL' | 'OWN' | 'ASSIGNED' | 'TEAM' | 'DEPARTMENT' | 'SHIFT' | 'GEO' | 'SCOPED';

export interface MyCapabilitiesPayload {
  tenantId: string;
  memberId: string | null;
  roles: string[];
  permissions: string[];
  pbac: Record<string, Record<string, PbacCapabilityLevel>>;
}

function summarizeConditionsScope(conditionsJson: string): PbacCapabilityLevel {
  if (conditionsJson.includes('"always":true') || conditionsJson.includes('"actor.tenantId"')) {
    return true;
  }
  if (conditionsJson.includes('"$inTeamOf"') || conditionsJson.includes('"actor.teamMemberIds"')) {
    return 'TEAM';
  }
  if (
    conditionsJson.includes('"$assignedTo"') ||
    conditionsJson.includes('"resource.assignedMemberId"')
  ) {
    return 'ASSIGNED';
  }
  if (
    conditionsJson.includes('"resource.createdByMemberId"') ||
    conditionsJson.includes('"resource.invitedByMemberId"') ||
    conditionsJson.includes('"resource.actorMemberId"') ||
    (conditionsJson.includes('"resource.id"') && conditionsJson.includes('"actor.memberId"'))
  ) {
    return 'OWN';
  }
  if (
    conditionsJson.includes('"actor.departmentIds"') ||
    conditionsJson.includes('"actor.primaryDepartmentId"')
  ) {
    return 'DEPARTMENT';
  }
  if (conditionsJson.includes('"actor.shiftIds"') || conditionsJson.includes('"actor.shiftId"')) {
    return 'SHIFT';
  }
  if (conditionsJson.includes('"actor.geoIds"') || conditionsJson.includes('"actor.regionId"')) {
    return 'GEO';
  }
  return 'SCOPED';
}

/**
 * Resolves my capabilities.
 */
export async function resolveMyCapabilities(req: Request): Promise<MyCapabilitiesPayload> {
  const tenantId = req.tenant!.id;
  const userId = req.user!.id;
  const effectiveRbac = await rbacService.resolveUserPermissions(tenantId, userId);
  const roles = req.isSupportSession
    ? ['SUPPORT']
    : (effectiveRbac.roles ?? req.membership?.roles ?? []);
  const roleIds = effectiveRbac.roleIds ?? req.membership?.roleIds ?? [];
  const groupIds = effectiveRbac.groupIds ?? req.membership?.groupIds ?? [];
  const permissions = req.isSupportSession
    ? (req.permissions ?? [])
    : (effectiveRbac.permissions ?? []);
  const isOwner = roles.includes('OWNER');

  const pbac: Record<string, Record<string, PbacCapabilityLevel>> = {};

  for (const resDef of PBAC_REGISTRY.resources) {
    const actionMap: Record<string, PbacCapabilityLevel> = {};
    const concreteActions = resDef.actions.filter((a) => a !== '*');

    if (req.isSupportSession) {
      for (const action of concreteActions)
        actionMap[action] =
          ['read', 'list'].includes(action) || req.supportSession?.scope === 'FULL_ADMIN';
      pbac[resDef.resource] = actionMap;
      continue;
    }

    if (isOwner) {
      for (const action of concreteActions) {
        actionMap[action] = true;
      }
      pbac[resDef.resource] = actionMap;
      continue;
    }

    await Promise.all(
      concreteActions.map(async (action) => {
        const effective = await pbacService.getEffectivePolicies(
          tenantId,
          roleIds,
          resDef.resource,
          action,
          groupIds,
        );
        const allowPolicies = effective.filter((p) => p.effect === 'allow');
        if (allowPolicies.length === 0) {
          actionMap[action] = false;
          return;
        }
        const unconditionalDeny = effective.some(
          (p) =>
            p.effect === 'deny' &&
            typeof p.conditions === 'object' &&
            p.conditions !== null &&
            (p.conditions as Record<string, unknown>).always === true,
        );
        if (unconditionalDeny) {
          actionMap[action] = false;
          return;
        }
        if (resDef.resource === 'whatsapp-templates' && action === 'sync') {
          req.actorContext ??= await buildActorContext(req);
          actionMap[action] = (
            await pbacService.evaluateAccess(tenantId, roleIds, resDef.resource, action, {
              actor: req.actorContext,
              resource: { tenantId },
              env: { currentTime: new Date() },
            })
          ).allowed;
          return;
        }
        const summary = summarizeConditionsScope(
          JSON.stringify(allowPolicies.map((p) => p.conditions)),
        );
        actionMap[action] = summary;
      }),
    );

    pbac[resDef.resource] = actionMap;
  }

  return {
    tenantId,
    memberId: req.membership?.id ?? null,
    roles,
    permissions,
    pbac,
  };
}

export const getMyCapabilities = asyncHandler(async (req: Request, res: Response) => {
  const capabilities = await resolveMyCapabilities(req);
  AppResponse.ok(capabilities, 'Capabilities resolved successfully').send(res);
});
