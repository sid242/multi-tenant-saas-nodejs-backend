import { and, eq, getTableColumns } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import { z } from 'zod';

import { emailMessages, emailSuppressions, emailTemplates } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import {
  enforceRelatedResourceAction,
  requireResourcePolicy,
  resourceActionFlag,
} from '@/modules/pbac/pbac.resource-scope';

import { createEmailTemplateDto, createSuppressionDto } from './email-templates.dto';
import { findTemplateById } from './email-templates.repository';

/**
 * Handles template action columns.
 * @param tenantId - Input parameter.
 */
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

/**
 * Handles suppression action columns.
 * @param tenantId - Input parameter.
 */
export async function suppressionActionColumns(tenantId: string) {
  const columns = getTableColumns(emailSuppressions);
  return {
    canDelete: await resourceActionFlag(
      tenantId,
      'email-suppressions',
      'delete',
      columns,
      'email-templates:delete',
    ),
  };
}

/**
 * Express middleware requiring email template policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireEmailTemplatePolicy: RequestHandler = (req, res, next) => {
  const parts = req.path.split('/').filter(Boolean);
  if (parts[0] === 'delivery-logs') {
    const logId = parts[1];
    if (logId && !z.string().uuid().safeParse(logId).success) {
      return next(AppError.badRequest('Invalid delivery log ID'));
    }
    return requireResourcePolicy({
      resource: 'email-delivery-logs',
      action: 'read',
      ...(logId
        ? {
            getTargetResource: async () => {
              const tenantId = req.tenant!.id;
              const [message] = await tenantDb()
                .select()
                .from(emailMessages)
                .where(and(eq(emailMessages.id, logId), eq(emailMessages.tenantId, tenantId)))
                .limit(1);
              if (!message) return null;
              if (message.templateId) {
                const [parent] = await tenantDb()
                  .select()
                  .from(emailTemplates)
                  .where(
                    and(
                      eq(emailTemplates.id, message.templateId),
                      eq(emailTemplates.tenantId, tenantId),
                    ),
                  )
                  .limit(1);
                if (parent) {
                  await enforceRelatedResourceAction(
                    'email-templates',
                    'read',
                    'email-templates:read',
                    parent,
                  );
                }
              }
              return message;
            },
          }
        : {}),
    })(req, res, next);
  }

  if (parts[0] === 'suppressions') {
    const suppressionId = parts[1];
    if (suppressionId && !z.string().uuid().safeParse(suppressionId).success) {
      return next(AppError.badRequest('Invalid suppression ID'));
    }
    const action = ['GET', 'HEAD'].includes(req.method)
      ? 'read'
      : req.method === 'DELETE'
        ? 'delete'
        : 'create';
    return requireResourcePolicy({
      resource: 'email-suppressions',
      action,
      ...(suppressionId
        ? {
            getTargetResource: async () => {
              const [record] = await tenantDb()
                .select()
                .from(emailSuppressions)
                .where(
                  and(
                    eq(emailSuppressions.id, suppressionId),
                    eq(emailSuppressions.tenantId, req.tenant!.id),
                  ),
                )
                .limit(1);
              return record ?? null;
            },
          }
        : req.method === 'POST'
          ? {
              getTargetResource: async () => {
                const data = createSuppressionDto.parse(req.body);
                const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
                const scope = {
                  departmentId:
                    data.departmentId === undefined ? defaults.departmentId : data.departmentId,
                  shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
                };
                await validateOrgScope(req.tenant!.id, scope, tenantDb());
                return {
                  ...data,
                  ...scope,
                  tenantId: req.tenant!.id,
                  createdByMemberId: req.membership?.id,
                };
              },
            }
          : {}),
    })(req, res, next);
  }

  const id = parts[0];
  const record = z.string().uuid().safeParse(id).success;
  let action: 'read' | 'delete' | 'send' | 'update' | 'create' = 'create';
  if (['GET', 'HEAD'].includes(req.method)) action = 'read';
  else if (req.method === 'DELETE') action = 'delete';
  else if (parts[1] === 'test-send') action = 'send';
  else if (record) action = 'update';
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
