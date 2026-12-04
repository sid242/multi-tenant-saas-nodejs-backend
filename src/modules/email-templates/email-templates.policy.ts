import { getTableColumns } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import { z } from 'zod';

import { emailTemplates } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults } from '@/db/tenancy/org-scope';
import { requireResourcePolicy, resourceActionFlag } from '@/modules/pbac/pbac.resource-scope';

import { createEmailTemplateDto } from './email-templates.dto';
import { findTemplateById } from './email-templates.repository';

export async function templateActionColumns(tenantId: string) {
  const columns = getTableColumns(emailTemplates);
  return {
    canUpdate: await resourceActionFlag(
      tenantId,
      'email-templates',
      'update',
      columns,
      'email-templates:write',
    ),
    canDelete: await resourceActionFlag(
      tenantId,
      'email-templates',
      'delete',
      columns,
      'email-templates:delete',
    ),
    canSend: await resourceActionFlag(
      tenantId,
      'email-templates',
      'send',
      columns,
      'email-templates:write',
    ),
  };
}

/** Delivery events and suppression administration have separate tenant contracts. */
export const requireEmailTemplatePolicy: RequestHandler = (req, res, next) => {
  const parts = req.path.split('/').filter(Boolean);
  if (['delivery-logs', 'suppressions'].includes(parts[0] ?? '')) return next();
  const id = parts[0];
  const record = z.string().uuid().safeParse(id).success;
  const action = ['GET', 'HEAD'].includes(req.method)
    ? 'read'
    : req.method === 'DELETE'
      ? 'delete'
      : parts[1] === 'test-send'
        ? 'send'
        : record
          ? 'update'
          : 'create';
  return requireResourcePolicy({
    resource: 'email-templates',
    action,
    ...(record && id
      ? {
          getTargetResource: () =>
            findTemplateById(id, req.tenant!.id).then((template) => template ?? null),
        }
      : req.method === 'POST'
        ? {
            getTargetResource: async () => {
              const data = createEmailTemplateDto.parse(req.body);
              const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
              return {
                ...data,
                tenantId: req.tenant!.id,
                createdByMemberId: req.membership?.id,
                departmentId:
                  data.departmentId === undefined ? defaults.departmentId : data.departmentId,
                shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
              };
            },
          }
        : {}),
  })(req, res, next);
};
