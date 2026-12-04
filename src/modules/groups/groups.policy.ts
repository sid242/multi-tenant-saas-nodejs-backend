import type { RequestHandler } from 'express';
import { z } from 'zod';

import { requireResourcePolicy } from '@/modules/pbac/pbac.resource-scope';

import { createGroupDto } from './groups.dto';
import { findGroupById } from './groups.repository';

export const requireGroupPolicy: RequestHandler = (req, res, next) => {
  const parts = req.path.split('/').filter(Boolean);
  const id = parts[0];
  const isRecord = z.string().uuid().safeParse(id).success;
  const action = ['GET', 'HEAD'].includes(req.method)
    ? 'read'
    : req.method === 'DELETE' && parts.length === 1
      ? 'delete'
      : isRecord
        ? 'update'
        : 'create';
  return requireResourcePolicy({
    resource: 'groups',
    action,
    ...(isRecord && id
      ? { getTargetResource: () => findGroupById(id, 'TENANT', req.tenant?.id) }
      : req.method === 'POST'
        ? {
            getTargetResource: () => {
              const input = createGroupDto.parse(req.body);
              return {
                ...input,
                tenantId: req.tenant?.id,
                createdByMemberId: req.membership?.id,
                departmentId:
                  input.departmentId === undefined
                    ? (req.actorContext?.primaryDepartmentId ?? null)
                    : input.departmentId,
                shiftId:
                  input.shiftId === undefined ? (req.actorContext?.shiftId ?? null) : input.shiftId,
              };
            },
          }
        : {}),
  })(req, res, next);
};
