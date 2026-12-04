import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import { z } from 'zod';

import {
  whatsAppBusinessAccounts,
  whatsAppCampaigns,
  whatsAppContacts,
  whatsAppConversations,
  whatsAppPhoneNumbers,
  whatsAppTemplates,
} from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import {
  enforceProposedResource,
  requireResourcePolicy,
  resourceActionFlag,
} from '@/modules/pbac/pbac.resource-scope';

import * as accountRepo from './repositories/whatsapp-account.repository';
import * as contactRepo from './repositories/whatsapp-contact.repository';
import { normalizePhoneNumber } from './utils/phone-number.util';
import {
  completeOnboardingSchema,
  createCampaignSchema,
  createContactSchema,
  createTemplateSchema,
  onboardingSessionSchema,
  presignWhatsAppAttachmentSchema,
} from './validators/whatsapp.dto';
import { WHATSAPP_PERMISSIONS as P } from './whatsapp.permissions';

/**
 * Express middleware requiring whats app contact policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireWhatsAppContactPolicy: RequestHandler = (req, res, next) => {
  const id = req.path.split('/').filter(Boolean)[0];
  if (id && !z.string().uuid().safeParse(id).success)
    return next(AppError.badRequest('Invalid contact ID'));
  const action = ['GET', 'HEAD'].includes(req.method) ? 'read' : id ? 'update-consent' : 'create';
  return requireResourcePolicy({
    resource: 'whatsapp-contacts',
    action,
    ...(id
      ? {
          getTargetResource: async () => {
            const [record] = await tenantDb()
              .select()
              .from(whatsAppContacts)
              .where(
                and(eq(whatsAppContacts.tenantId, req.tenant!.id), eq(whatsAppContacts.id, id)),
              )
              .limit(1);
            return record ?? null;
          },
        }
      : req.method === 'POST'
        ? {
            getTargetResource: async () => {
              const data = createContactSchema.parse(req.body);
              return {
                ...data,
                ...(await whatsAppOrgScope(req.tenant!.id, req.user?.id, data)),
                tenantId: req.tenant!.id,
                createdByMemberId: req.membership?.id,
              };
            },
          }
        : {}),
  })(req, res, next);
};

export const requireWhatsAppAccountRead = requireResourcePolicy({
  resource: 'whatsapp-accounts',
  action: 'read',
});
export const requireWhatsAppAccountManage = requireResourcePolicy({
  resource: 'whatsapp-accounts',
  action: 'update',
});
export const requireWhatsAppAccountTarget = requireResourcePolicy({
  resource: 'whatsapp-accounts',
  action: 'update',
  getTargetResource: async (req) => {
    const id = z.string().uuid().parse(req.params.accountId);
    const [record] = await tenantDb()
      .select()
      .from(whatsAppBusinessAccounts)
      .where(
        and(
          eq(whatsAppBusinessAccounts.tenantId, req.tenant!.id),
          eq(whatsAppBusinessAccounts.id, id),
        ),
      )
      .limit(1);
    return record ?? null;
  },
});
export const requireWhatsAppPhoneTarget = requireResourcePolicy({
  resource: 'whatsapp-accounts',
  action: 'update',
  getTargetResource: async (req) => {
    const id = z.string().uuid().parse(req.params.id);
    const [record] = await tenantDb()
      .select({ account: whatsAppBusinessAccounts })
      .from(whatsAppPhoneNumbers)
      .innerJoin(
        whatsAppBusinessAccounts,
        and(
          eq(whatsAppBusinessAccounts.id, whatsAppPhoneNumbers.businessAccountId),
          eq(whatsAppBusinessAccounts.tenantId, whatsAppPhoneNumbers.tenantId),
        ),
      )
      .where(
        and(eq(whatsAppPhoneNumbers.tenantId, req.tenant!.id), eq(whatsAppPhoneNumbers.id, id)),
      )
      .limit(1);
    return record?.account ?? null;
  },
});
/**
 * Express middleware requiring whats app onboarding.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireWhatsAppOnboarding: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = req.tenant!.id;
    const isComplete = req.path.endsWith('/complete');
    const data = isComplete
      ? completeOnboardingSchema.parse(req.body)
      : onboardingSessionSchema.parse(req.body ?? {});
    const [existing] = data.wabaId
      ? await tenantDb()
          .select()
          .from(whatsAppBusinessAccounts)
          .where(
            and(
              eq(whatsAppBusinessAccounts.tenantId, tenantId),
              eq(whatsAppBusinessAccounts.wabaId, data.wabaId),
            ),
          )
          .limit(1)
      : [];
    return requireResourcePolicy({
      resource: 'whatsapp-accounts',
      action: existing ? 'update' : 'create',
      getTargetResource: async () =>
        existing ?? {
          ...(await whatsAppOrgScope(
            tenantId,
            req.user?.id,
            isComplete ? completeOnboardingSchema.parse(req.body) : {},
          )),
          tenantId,
          createdByMemberId: req.membership?.id,
          wabaId: data.wabaId,
          connectionStatus: 'CONNECTED',
        },
    })(req, res, next);
  } catch (error) {
    next(error);
  }
};

/**
 * Checks whats app onboarding scope.
 * @param req - Input parameter.
 * @param next - Input parameter.
 */
export const checkWhatsAppOnboardingScope: RequestHandler = async (req, _res, next) => {
  try {
    const data = completeOnboardingSchema.parse(req.valid?.body ?? req.body);
    const tenantId = req.tenant!.id;
    const [existing] = await tenantDb()
      .select()
      .from(whatsAppBusinessAccounts)
      .where(
        and(
          eq(whatsAppBusinessAccounts.tenantId, tenantId),
          eq(whatsAppBusinessAccounts.wabaId, data.wabaId),
        ),
      )
      .limit(1);
    const scope = existing
      ? {
          departmentId: data.departmentId === undefined ? existing.departmentId : data.departmentId,
          shiftId: data.shiftId === undefined ? existing.shiftId : data.shiftId,
        }
      : await whatsAppOrgScope(tenantId, req.user?.id, data);
    await validateOrgScope(tenantId, scope, tenantDb());
    await enforceProposedResource('whatsapp-accounts', {
      ...existing,
      ...scope,
      tenantId,
      wabaId: data.wabaId,
      createdByMemberId: existing ? existing.createdByMemberId : req.membership?.id,
      connectionStatus: 'CONNECTED',
    });
    next();
  } catch (error) {
    next(error);
  }
};

async function conversationTarget(tenantId: string, id: string) {
  const [record] = await tenantDb()
    .select()
    .from(whatsAppConversations)
    .where(and(eq(whatsAppConversations.tenantId, tenantId), eq(whatsAppConversations.id, id)))
    .limit(1);
  return record ?? null;
}

/**
 * Express middleware requiring whats app conversation policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireWhatsAppConversationPolicy: RequestHandler = (req, res, next) => {
  const id = req.path.split('/').filter(Boolean)[0];
  if (id && !z.string().uuid().safeParse(id).success)
    return next(AppError.badRequest('Invalid conversation ID'));
  const action = ['GET', 'HEAD'].includes(req.method)
    ? 'read'
    : req.method === 'PATCH'
      ? 'assign'
      : 'reply';
  return requireResourcePolicy({
    resource: 'whatsapp-conversations',
    action,
    ...(id ? { getTargetResource: () => conversationTarget(req.tenant!.id, id) } : {}),
  })(req, res, next);
};

/** Resolve the same destination as the sender before any contact/message/provider mutation. */
export const requireWhatsAppOutboundPolicy = requireResourcePolicy({
  resource: 'whatsapp-conversations',
  action: 'reply',
  getTargetResource: async (req) => {
    const body = z.object({ to: z.string(), phoneNumberId: z.string().optional() }).parse(req.body);
    const tenantId = req.tenant!.id;
    const numbers = await accountRepo.listPhoneNumbers(tenantId);
    const phone = body.phoneNumberId
      ? numbers.find((row) => row.phoneNumberId === body.phoneNumberId)
      : (numbers.find((row) => row.isDefault) ?? numbers[0]);
    if (!phone || !phone.isEnabled) throw AppError.badRequest('Sending number is unavailable');
    const contact = await contactRepo.findContactByPhoneNumber(
      tenantId,
      normalizePhoneNumber(body.to),
    );
    if (contact) {
      const [existing] = await tenantDb()
        .select()
        .from(whatsAppConversations)
        .where(
          and(
            eq(whatsAppConversations.tenantId, tenantId),
            eq(whatsAppConversations.phoneNumberId, phone.phoneNumberId),
            eq(whatsAppConversations.contactId, contact.id),
          ),
        )
        .limit(1);
      if (existing) return existing;
    }
    return {
      tenantId,
      createdByMemberId: req.membership?.id,
      assignedMemberId: null,
      ...(await memberOrgDefaults(tenantId, req.user?.id, tenantDb())),
      phoneNumberId: phone.phoneNumberId,
    };
  },
});

/**
 * Express middleware requiring whats app attachment presign policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireWhatsAppAttachmentPresignPolicy: RequestHandler = (req, res, next) => {
  const parsed = presignWhatsAppAttachmentSchema.safeParse(req.valid?.body ?? req.body);
  if (!parsed.success) return next();
  if (parsed.data.conversationId) {
    return requireResourcePolicy({
      resource: 'whatsapp-conversations',
      action: 'reply',
      getTargetResource: () => conversationTarget(req.tenant!.id, parsed.data.conversationId!),
    })(req, res, next);
  }
  if (parsed.data.to) {
    return requireWhatsAppOutboundPolicy(req, res, next);
  }
  return requireResourcePolicy({
    resource: 'whatsapp-conversations',
    action: 'reply',
    getTargetResource: async () => ({
      tenantId: req.tenant!.id,
      createdByMemberId: req.membership?.id,
      assignedMemberId: null,
      ...(await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb())),
    }),
  })(req, res, next);
};

async function templateTarget(tenantId: string, id: string) {
  const [record] = await tenantDb()
    .select()
    .from(whatsAppTemplates)
    .where(and(eq(whatsAppTemplates.tenantId, tenantId), eq(whatsAppTemplates.id, id)))
    .limit(1);
  return record ?? null;
}
async function campaignTarget(tenantId: string, id: string) {
  const [record] = await tenantDb()
    .select()
    .from(whatsAppCampaigns)
    .where(and(eq(whatsAppCampaigns.tenantId, tenantId), eq(whatsAppCampaigns.id, id)))
    .limit(1);
  return record ?? null;
}

/**
 * Handles whats app org scope.
 * @param tenantId - Input parameter.
 * @param actorUserId - Input parameter.
 * @param input - Input parameter.
 */
export async function whatsAppOrgScope(
  tenantId: string,
  actorUserId: string | null | undefined,
  input: { departmentId?: string | null; shiftId?: string | null },
) {
  const defaults = await memberOrgDefaults(tenantId, actorUserId ?? undefined, tenantDb());
  const scope = {
    departmentId: input.departmentId === undefined ? defaults.departmentId : input.departmentId,
    shiftId: input.shiftId === undefined ? defaults.shiftId : input.shiftId,
  };
  await validateOrgScope(tenantId, scope, tenantDb());
  return scope;
}

/**
 * Handles whats app template actions.
 * @param tenantId - Input parameter.
 */
export async function whatsAppTemplateActions(tenantId: string) {
  const columns = getTableColumns(whatsAppTemplates);
  const accountScope = await accountRepo.accountPolicyWhere(tenantId);
  const sourceVisible = sql<boolean>`EXISTS (SELECT 1 FROM ${whatsAppBusinessAccounts} WHERE ${whatsAppBusinessAccounts.tenantId} = ${whatsAppTemplates.tenantId} AND ${whatsAppBusinessAccounts.id} = ${whatsAppTemplates.businessAccountId} ${accountScope ? sql`AND ${accountScope}` : sql``})`;
  return {
    canUpdate: await resourceActionFlag(
      tenantId,
      'whatsapp-templates',
      'update',
      columns,
      P.TEMPLATE_WRITE,
    ),
    canDelete: and(
      sourceVisible,
      await resourceActionFlag(
        tenantId,
        'whatsapp-templates',
        'delete',
        columns,
        P.TEMPLATE_DELETE,
      ),
    )!,
    canSubmit: and(
      sourceVisible,
      await resourceActionFlag(
        tenantId,
        'whatsapp-templates',
        'submit',
        columns,
        P.TEMPLATE_SUBMIT,
      ),
    )!,
  };
}
/**
 * Handles whats app campaign actions.
 * @param tenantId - Input parameter.
 */
export async function whatsAppCampaignActions(tenantId: string) {
  return {
    canManage: await resourceActionFlag(
      tenantId,
      'whatsapp-campaigns',
      'manage',
      getTableColumns(whatsAppCampaigns),
      P.CAMPAIGN_MANAGE,
    ),
  };
}

/**
 * Express middleware requiring whats app template policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireWhatsAppTemplatePolicy: RequestHandler = (req, res, next) => {
  const parts = req.path.split('/').filter(Boolean),
    id = parts[0];
  if (id && id !== 'sync' && !z.string().uuid().safeParse(id).success)
    return next(AppError.badRequest('Invalid template ID'));
  const action = ['GET', 'HEAD'].includes(req.method)
    ? 'read'
    : req.method === 'DELETE'
      ? 'delete'
      : id === 'sync'
        ? 'sync'
        : parts[1] === 'submit'
          ? 'submit'
          : id
            ? 'update'
            : 'create';
  return requireResourcePolicy({
    resource: 'whatsapp-templates',
    action,
    ...(id === 'sync'
      ? { getTargetResource: () => ({ tenantId: req.tenant!.id }) }
      : id
        ? { getTargetResource: () => templateTarget(req.tenant!.id, id) }
        : req.method === 'POST'
          ? {
              getTargetResource: async () => {
                const data = createTemplateSchema.parse(req.body);
                return {
                  ...data,
                  ...(await whatsAppOrgScope(req.tenant!.id, req.user?.id, data)),
                  tenantId: req.tenant!.id,
                  createdByMemberId: req.membership?.id,
                };
              },
            }
          : {}),
  })(req, res, next);
};

/**
 * Express middleware requiring whats app campaign policy.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export const requireWhatsAppCampaignPolicy: RequestHandler = (req, res, next) => {
  const id = req.path.split('/').filter(Boolean)[0];
  if (id && !z.string().uuid().safeParse(id).success)
    return next(AppError.badRequest('Invalid campaign ID'));
  const action = ['GET', 'HEAD'].includes(req.method) ? 'read' : id ? 'manage' : 'create';
  return requireResourcePolicy({
    resource: 'whatsapp-campaigns',
    action,
    ...(id
      ? { getTargetResource: () => campaignTarget(req.tenant!.id, id) }
      : req.method === 'POST'
        ? {
            getTargetResource: async () => {
              const data = createCampaignSchema.parse(req.body);
              return {
                ...data,
                ...(await whatsAppOrgScope(req.tenant!.id, req.user?.id, data)),
                tenantId: req.tenant!.id,
                createdByMemberId: req.membership?.id,
              };
            },
          }
        : {}),
  })(req, res, next);
};
