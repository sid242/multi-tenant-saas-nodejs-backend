import type { RequestHandler } from 'express';
import { z } from 'zod';

import { requirePermission } from '@/middleware/rbac';
import { requireResourcePolicy } from '@/modules/pbac/pbac.resource-scope';

import { addressBodyDto } from './addresses.dto';
import { findById, type OwnerScope } from './addresses.repository';

/**
 * Normalizes address resource.
 * @param record - Input parameter.
 */
export function normalizeAddressResource(record: Record<string, unknown>): Record<string, unknown> {
  return {
    ...record,
    ...Object.fromEntries(
      ['stateGeoId', 'districtGeoId', 'localityGeoId'].map((key) => [
        key,
        record[key] == null ? null : String(record[key]),
      ]),
    ),
  };
}

/**
 * Express middleware requiring address policy.
 * @param ownerType - Input parameter.
 */
export function requireAddressPolicy(ownerType: 'TENANT' | 'MEMBER'): RequestHandler {
  return (req, res, next) => {
    const parts = req.path.split('/').filter(Boolean);
    const id = parts[ownerType === 'MEMBER' ? 1 : 0];
    const scope: OwnerScope = {
      ownerType,
      tenantId: req.tenant?.id,
      ownerId: ownerType === 'MEMBER' ? (parts[0] ?? '') : (req.tenant?.id ?? ''),
    };
    const isRecord = z.string().uuid().safeParse(id).success;
    let action: 'read' | 'delete' | 'update' | 'create' = 'create';
    if (['GET', 'HEAD'].includes(req.method)) action = 'read';
    else if (req.method === 'DELETE') action = 'delete';
    else if (isRecord) action = 'update';
    const policy = requireResourcePolicy({
      resource: 'addresses',
      action,
      ...(isRecord && id
        ? {
            getTargetResource: async () => {
              const record = await findById(id, scope);
              return record ? normalizeAddressResource(record) : null;
            },
          }
        : req.method === 'POST'
          ? {
              getTargetResource: () =>
                normalizeAddressResource({
                  ...addressBodyDto.parse(req.body),
                  tenantId: req.tenant?.id,
                  ownerType,
                  memberId: ownerType === 'MEMBER' ? scope.ownerId : null,
                  createdByMemberId: req.membership?.id,
                  departmentId: req.actorContext?.primaryDepartmentId ?? null,
                  shiftId: req.actorContext?.shiftId ?? null,
                }),
            }
          : {}),
    });
    const permission =
      ownerType === 'MEMBER'
        ? `member-addresses:${action === 'read' ? 'read' : 'update'}`
        : `addresses:${action === 'read' ? 'read' : action === 'delete' ? 'delete' : 'write'}`;
    return requirePermission(permission)(req, res, (error) =>
      error ? next(error) : policy(req, res, next),
    );
  };
}
