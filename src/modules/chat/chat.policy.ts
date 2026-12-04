import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import { z } from 'zod';

import { chatChannels } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { requireResourcePolicy } from '@/modules/pbac/pbac.resource-scope';

import { createChannelDto } from './chat.dto';

async function channelTarget(tenantId: string, channelId: string) {
  const [record] = await tenantDb()
    .select()
    .from(chatChannels)
    .where(and(eq(chatChannels.tenantId, tenantId), eq(chatChannels.id, channelId)))
    .limit(1);
  return record ?? null;
}

/**
 * Express middleware requiring tenant chat policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireTenantChatPolicy: RequestHandler = (req, res, next) => {
  const parts = req.path.split('/').filter(Boolean);
  const resourceRoot = parts[0];
  const channelIdFromParam =
    resourceRoot === 'channels' &&
    parts[1] &&
    parts[1] !== 'direct' &&
    z.string().uuid().safeParse(parts[1]).success
      ? parts[1]
      : undefined;
  const channelIdFromInput =
    resourceRoot === 'attachments'
      ? z
          .string()
          .uuid()
          .safeParse(req.method === 'GET' ? req.query?.channelId : req.body?.channelId).data
      : undefined;
  const targetChannelId = channelIdFromParam ?? channelIdFromInput;

  let action: 'read' | 'create' | 'update' | 'write';
  if (['GET', 'HEAD'].includes(req.method)) {
    action = 'read';
  } else if (
    resourceRoot === 'channels' &&
    (!parts[1] || parts[1] === 'direct') &&
    req.method === 'POST'
  ) {
    action = 'create';
  } else if (
    resourceRoot === 'channels' &&
    channelIdFromParam &&
    parts.length === 2 &&
    req.method === 'PATCH'
  ) {
    action = 'update';
  } else if (
    resourceRoot === 'channels' &&
    channelIdFromParam &&
    ['preferences', 'read'].includes(parts[2] ?? '')
  ) {
    action = 'read';
  } else {
    action = 'write';
  }

  return requireResourcePolicy({
    resource: 'chat',
    action,
    ...(targetChannelId
      ? { getTargetResource: () => channelTarget(req.tenant!.id, targetChannelId) }
      : action === 'create'
        ? {
            getTargetResource: async () => {
              const parsed =
                parts[1] === 'direct' ? {} : createChannelDto.parse(req.valid?.body ?? req.body);
              const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
              const rawDept = (parsed as { departmentId?: string | null }).departmentId;
              const rawShift = (parsed as { shiftId?: string | null }).shiftId;
              const scope = {
                departmentId: rawDept === undefined ? defaults.departmentId : rawDept,
                shiftId: rawShift === undefined ? defaults.shiftId : rawShift,
              };
              await validateOrgScope(req.tenant!.id, scope, tenantDb());
              return {
                ...parsed,
                ...scope,
                tenantId: req.tenant!.id,
                createdByMemberId: req.membership?.id,
                type:
                  parts[1] === 'direct'
                    ? 'DIRECT'
                    : ((parsed as { type?: string }).type ?? 'PUBLIC'),
              };
            },
          }
        : {}),
  })(req, res, next);
};
