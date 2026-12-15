import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import {
  completeOnboardingSchema,
  contactConsentSchema,
  conversationAssignmentSchema,
  conversationReplySchema,
  createCampaignSchema,
  createContactSchema,
  createTemplateSchema,
  listContactsSchema,
  listConversationsSchema,
  listMessagesSchema,
  listTemplatesSchema,
  onboardingSessionSchema,
  presignWhatsAppAttachmentSchema,
  scheduleCampaignSchema,
  updatePhoneNumberSchema,
  updateTemplateSchema,
  whatsAppAttachmentParamsSchema,
  whatsAppPaginationSchema,
} from '@/modules/whatsapp/validators/whatsapp.dto';

/**
 * Registers WhatsApp docs.
 */
export function registerWhatsAppDocs(registry: OpenAPIRegistry): void {
  for (const resource of ['conversations', 'campaigns', 'contacts'] as const) {
    registry.registerPath({
      method: 'get',
      path: `/api/v1/platform/whatsapp/tenants/${resource}`,
      tags: ['WhatsApp'],
      summary: `Read-only platform oversight of workspace ${resource}`,
      description:
        'Requires platform staff authentication and platform_whatsapp:read. Returns public metadata, not message bodies or credentials. Search filters workspace names.',
      security: [{ [bearerAuth.name]: [] }],
      request: {
        query: z.object({
          page: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(100).optional(),
          tenantId: z.string().uuid().optional(),
          search: z.string().max(100).optional(),
        }),
      },
      responses: {
        200: successResponse(
          z.object({
            items: z.array(
              z
                .object({
                  id: z.string().uuid(),
                  tenantId: z.string().uuid(),
                  tenantName: z.string().nullable(),
                  tenantSlug: z.string().nullable(),
                  createdAt: z.string(),
                })
                .passthrough(),
            ),
            total: z.number().int(),
            page: z.number().int(),
            limit: z.number().int(),
          }),
        ),
        401: errorResponse('Platform authentication required'),
        403: errorResponse('Missing platform WhatsApp read permission'),
      },
    });
  }
  registry.registerPath({
    method: 'get',
    path: '/api/v1/whatsapp/overview',
    tags: ['WhatsApp'],
    summary: 'Policy-scoped unread inbox count',
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(z.object({ unreadCount: z.number().int().nonnegative() })),
      403: errorResponse('Forbidden'),
    },
  });
  const scope = {
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    createdByMemberId: z.string().uuid().nullable(),
    departmentId: z.string().uuid().nullable(),
    shiftId: z.string().uuid().nullable(),
  };
  const conversation = registry.register(
    'WhatsAppConversation',
    z.object({
      ...scope,
      assignedMemberId: z.string().uuid().nullable(),
      assignedStaffId: z
        .string()
        .uuid()
        .nullable()
        .describe('Compatibility field referring to User.id, not PlatformStaff.id'),
      contactId: z.string().uuid(),
      phoneNumberId: z.string(),
      status: z.enum(['OPEN', 'PENDING', 'CLOSED']),
      canReply: z.boolean().optional(),
      canAssign: z.boolean().optional(),
    }),
  );
  const message = registry.register(
    'WhatsAppMessage',
    z.object({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      conversationId: z.string().uuid().nullable(),
      contactId: z.string().uuid(),
      direction: z.enum(['INBOUND', 'OUTBOUND']),
      messageType: z.string(),
      body: z.string().nullable(),
      internalStatus: z.string(),
    }),
  );
  const inbox = {
    tags: ['WhatsApp'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Conversation PBAC scopes inbox and message history, including standalone message endpoints. Reply and assign are separate actions; assignment rechecks proposed assignee and organization tags. Direct outbound sends evaluate reply policy before mutations or provider access. Unknown historical/orphan message scope is hidden from unprivileged readers. Tenant socket rooms carry only tenantId/invalidated notifications; clients refetch through scoped HTTP.',
  };
  const inboxErrors = {
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Permission or policy denied'),
    404: errorResponse('Record not found'),
  };
  const inboxParams = z.object({ id: z.string().uuid() });
  const contact = registry.register(
    'WhatsAppContact',
    z.object({
      ...scope,
      phoneNumber: z.string(),
      displayName: z.string().nullable(),
      canManageConsent: z.boolean().optional(),
    }),
  );
  const contactAccess = {
    tags: ['WhatsApp'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Requires contact RBAC and whatsapp-contacts PBAC. Read scopes apply in SQL; consent updates use the separate update-consent action on the contact parent. New contacts use trusted member and structured organization defaults, never legacy labels. Delivery workflows require readable contacts; creating a new recipient additionally requires contact-manage RBAC and create PBAC. Hidden opt-outs cannot be treated as missing consent. Historical unknown creators remain null.',
  };
  registry.registerPath({
    ...contactAccess,
    method: 'get',
    path: '/api/v1/whatsapp/contacts',
    summary: 'List scoped contacts',
    request: { query: listContactsSchema },
    responses: { 200: successResponse(z.array(contact)), ...inboxErrors },
  });
  registry.registerPath({
    ...contactAccess,
    method: 'get',
    path: '/api/v1/whatsapp/contacts/{id}',
    summary: 'Read a scoped contact',
    request: { params: inboxParams },
    responses: { 200: successResponse(contact), ...inboxErrors },
  });
  registry.registerPath({
    ...contactAccess,
    method: 'post',
    path: '/api/v1/whatsapp/contacts',
    summary: 'Create a contact with canonical member attribution',
    request: { body: { content: { 'application/json': { schema: createContactSchema } } } },
    responses: { 201: successResponse(contact), ...inboxErrors },
  });
  registry.registerPath({
    ...contactAccess,
    method: 'patch',
    path: '/api/v1/whatsapp/contacts/{id}/consent',
    summary: 'Atomically update consent within its parent contact scope',
    request: {
      params: inboxParams,
      body: { content: { 'application/json': { schema: contactConsentSchema } } },
    },
    responses: {
      200: successResponse(
        z
          .object({
            contactId: z.string().uuid(),
            purpose: z.string(),
            status: z.enum(['OPTED_IN', 'OPTED_OUT']),
          })
          .passthrough()
          .describe(
            'Full consent metadata requires independent contact read access; write-only callers receive an acknowledgement with contactId, purpose and status.',
          ),
      ),
      ...inboxErrors,
    },
  });
  const account = registry.register(
    'WhatsAppAccount',
    z.object({
      ...scope,
      updatedByMemberId: z.string().uuid().nullable(),
      wabaId: z.string(),
      displayName: z.string().nullable(),
      connectionStatus: z.string(),
      canManage: z.boolean(),
    }),
  );
  const phone = registry.register(
    'WhatsAppPhoneNumber',
    z.object({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      businessAccountId: z.string().uuid(),
      phoneNumberId: z.string(),
      displayPhoneNumber: z.string(),
      isEnabled: z.boolean(),
      isDefault: z.boolean(),
      canManage: z.boolean(),
    }),
  );
  const accountAccess = {
    tags: ['WhatsApp'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Requires route RBAC and whatsapp-accounts PBAC. Phones inherit their same-tenant account scope. New connections require create; reconnections, disconnect and phone changes require update. Current and proposed organization scopes are checked. Creator identity is immutable; historical unknown actors are preserved. Credential ciphertext and key metadata are never returned.',
  };
  registry.registerPath({
    ...accountAccess,
    method: 'get',
    path: '/api/v1/whatsapp/accounts',
    summary: 'Read the scoped connected account',
    responses: { 200: successResponse(account.nullable()), ...inboxErrors },
  });
  registry.registerPath({
    ...accountAccess,
    method: 'post',
    path: '/api/v1/whatsapp/onboarding/session',
    summary: 'Create an actor-bound, optionally account-bound single-use onboarding state',
    request: { body: { content: { 'application/json': { schema: onboardingSessionSchema } } } },
    responses: {
      201: successResponse(
        z.object({
          state: z.string(),
          appId: z.string().optional(),
          configId: z.string().optional(),
          graphVersion: z.string(),
        }),
      ),
      ...inboxErrors,
    },
  });
  registry.registerPath({
    ...accountAccess,
    method: 'post',
    path: '/api/v1/whatsapp/onboarding/complete',
    summary: 'Consume onboarding state atomically and connect an authorized account',
    request: { body: { content: { 'application/json': { schema: completeOnboardingSchema } } } },
    responses: {
      200: successResponse(
        z.object({
          accountId: z.string().uuid(),
          wabaId: z.string(),
          phoneNumbersCount: z.number(),
        }),
      ),
      ...inboxErrors,
    },
  });
  registry.registerPath({
    ...accountAccess,
    method: 'delete',
    path: '/api/v1/whatsapp/accounts/{accountId}',
    summary: 'Disconnect an authorized account',
    request: { params: z.object({ accountId: z.string().uuid() }) },
    responses: { 200: successResponse(z.object({ success: z.literal(true) })), ...inboxErrors },
  });
  registry.registerPath({
    ...accountAccess,
    method: 'get',
    path: '/api/v1/whatsapp/phone-numbers',
    summary: 'List phones belonging to readable accounts',
    responses: { 200: successResponse(z.array(phone)), ...inboxErrors },
  });
  registry.registerPath({
    ...accountAccess,
    description: `${accountAccess.description} Default-number changes reject an existing hidden default. Enable/default changes are transactional. The response additionally requires phone-read RBAC and independently applies account read policy; write access alone returns no phone details.`,
    method: 'patch',
    path: '/api/v1/whatsapp/phone-numbers/{id}',
    summary: 'Update a phone by its database UUID',
    request: {
      params: inboxParams,
      body: { content: { 'application/json': { schema: updatePhoneNumberSchema } } },
    },
    responses: { 200: successResponse(z.array(phone)), ...inboxErrors },
  });
  const usageAccess = {
    tags: ['WhatsApp'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Requires usage-read RBAC and whatsapp-usage read PBAC. Lists and aggregates apply the same SQL predicate. For unprivileged callers, usage must also match a same-tenant provider message and phone with a readable parent conversation. Unknown historical/orphan usage is hidden. Cost breakdowns preserve currency; totalEstimatedCost is a legacy mixed-currency compatibility field.',
  };
  registry.registerPath({
    ...usageAccess,
    method: 'get',
    path: '/api/v1/whatsapp/usage/summary',
    summary: 'Summarize scoped usage by currency and category',
    responses: {
      200: successResponse(
        z.object({
          totalMessages: z.number(),
          totalEstimatedCost: z.string(),
          estimatedCostByCurrency: z.array(
            z.object({ currency: z.string(), estimatedCost: z.string() }),
          ),
          categoryBreakdown: z.array(z.object({ category: z.string(), count: z.number() })),
        }),
      ),
      ...inboxErrors,
    },
  });
  registry.registerPath({
    ...usageAccess,
    method: 'get',
    path: '/api/v1/whatsapp/usage/messages',
    summary: 'List scoped usage records',
    request: { query: whatsAppPaginationSchema },
    responses: {
      200: successResponse(
        z.array(
          z.object({
            id: z.string().uuid(),
            tenantId: z.string().uuid(),
            providerMessageId: z.string(),
            phoneNumberId: z.string(),
            currency: z.string(),
            estimatedCost: z.string(),
            templateCategory: z.string(),
          }),
        ),
      ),
      ...inboxErrors,
    },
  });
  registry.registerPath({
    ...inbox,
    method: 'get',
    path: '/api/v1/whatsapp/conversations',
    summary: 'List scoped inbox conversations',
    request: { query: listConversationsSchema },
    responses: { 200: successResponse(z.array(conversation)), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'get',
    path: '/api/v1/whatsapp/conversations/{id}/messages',
    summary: 'Read an authorized conversation history',
    request: { params: inboxParams, query: whatsAppPaginationSchema },
    responses: { 200: successResponse(z.array(message)), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'get',
    path: '/api/v1/whatsapp/messages',
    summary: 'List messages through their parent conversation scopes',
    request: { query: listMessagesSchema },
    responses: { 200: successResponse(z.array(message)), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'get',
    path: '/api/v1/whatsapp/messages/{id}',
    summary: 'Read a message with an authorized conversation parent',
    request: { params: inboxParams },
    responses: { 200: successResponse(message), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'post',
    path: '/api/v1/whatsapp/conversations/{id}/reply',
    summary: 'Reply to an authorized conversation',
    request: {
      params: inboxParams,
      body: { content: { 'application/json': { schema: conversationReplySchema } } },
    },
    responses: { 200: successResponse(message), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'patch',
    path: '/api/v1/whatsapp/conversations/{id}/assignment',
    summary: 'Assign a conversation and its explicit organization tags',
    request: {
      params: inboxParams,
      body: { content: { 'application/json': { schema: conversationAssignmentSchema } } },
    },
    responses: { 200: successResponse(conversation), ...inboxErrors },
  });
  const template = registry.register(
    'WhatsAppTemplate',
    createTemplateSchema.extend({
      ...scope,
      businessAccountId: z.string().uuid(),
      status: z.enum([
        'DRAFT',
        'SUBMITTED',
        'PENDING',
        'APPROVED',
        'REJECTED',
        'PAUSED',
        'DISABLED',
        'DELETED',
      ]),
      updatedByMemberId: z.string().uuid().nullable(),
      canUpdate: z.boolean().optional(),
      canDelete: z.boolean().optional(),
      canSubmit: z.boolean().optional(),
    }),
  );
  const campaign = registry.register(
    'WhatsAppCampaign',
    z.object({
      ...scope,
      name: z.string(),
      templateId: z.string().uuid(),
      phoneNumberId: z.string(),
      status: z.enum([
        'DRAFT',
        'SCHEDULED',
        'SENDING',
        'COMPLETED',
        'PAUSED',
        'CANCELLED',
        'FAILED',
      ]),
      totalRecipients: z.number(),
      acceptedCount: z.number(),
      deliveredCount: z.number(),
      readCount: z.number(),
      failedCount: z.number(),
      canManage: z.boolean().optional(),
    }),
  );
  const common = {
    tags: ['WhatsApp'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Tenant RBAC and resource PBAC are both required. Reads, totals and recipient summaries are scoped in SQL. Mutations recheck proposed scope; actor member IDs are derived server-side. Legacy actor fields remain compatible. Meta synchronization needs a policy that permits the workspace-level sync target; per-template ownership alone does not authorize it.',
  };
  const errors = {
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Permission or policy denied'),
    404: errorResponse('Record not found'),
  };
  const params = z.object({ id: z.string().uuid() });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/whatsapp/templates',
    summary: 'List policy-visible WhatsApp templates',
    request: { query: listTemplatesSchema },
    responses: {
      200: successResponse(z.object({ items: z.array(template), total: z.number() })),
      ...errors,
    },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/whatsapp/templates',
    summary: 'Create a scoped WhatsApp draft',
    request: { body: { content: { 'application/json': { schema: createTemplateSchema } } } },
    responses: { 201: successResponse(template), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/whatsapp/templates/{id}',
    summary: 'Read a policy-visible template',
    request: { params },
    responses: { 200: successResponse(template), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'patch',
    path: '/api/v1/whatsapp/templates/{id}',
    summary: 'Update an authorized template',
    request: {
      params,
      body: { content: { 'application/json': { schema: updateTemplateSchema } } },
    },
    responses: { 200: successResponse(template), ...errors },
  });
  for (const action of ['submit', 'sync'] as const)
    registry.registerPath({
      ...common,
      method: 'post',
      path:
        action === 'sync'
          ? '/api/v1/whatsapp/templates/sync'
          : '/api/v1/whatsapp/templates/{id}/submit',
      summary:
        action === 'sync' ? 'Synchronize provider templates' : 'Submit an authorized template',
      ...(action === 'submit' ? { request: { params } } : {}),
      responses: { 200: successResponse(z.unknown()), ...errors },
    });
  registry.registerPath({
    ...common,
    method: 'delete',
    path: '/api/v1/whatsapp/templates/{id}',
    summary: 'Delete an authorized template',
    request: { params },
    responses: { 200: successResponse(z.unknown()), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/whatsapp/campaigns',
    summary: 'List policy-visible campaigns',
    responses: { 200: successResponse(z.array(campaign)), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/whatsapp/campaigns',
    summary: 'Create a scoped campaign using a readable approved template',
    request: { body: { content: { 'application/json': { schema: createCampaignSchema } } } },
    responses: { 201: successResponse(campaign), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/whatsapp/campaigns/{id}',
    summary: 'Read a campaign and its scoped recipient summary',
    request: { params },
    responses: {
      200: successResponse(
        campaign.extend({
          recipients: z.array(
            z.object({
              id: z.string().uuid(),
              campaignId: z.string().uuid(),
              contactId: z.string().uuid(),
              status: z.string(),
            }),
          ),
        }),
      ),
      ...errors,
    },
  });
  for (const action of ['schedule', 'cancel'] as const)
    registry.registerPath({
      ...common,
      method: 'post',
      path: `/api/v1/whatsapp/campaigns/{id}/${action}`,
      summary: `${action} an authorized campaign`,
      request: {
        params,
        ...(action === 'schedule'
          ? { body: { content: { 'application/json': { schema: scheduleCampaignSchema } } } }
          : {}),
      },
      responses: { 200: successResponse(z.unknown()), ...errors },
    });
  registry.registerPath({
    ...inbox,
    method: 'post',
    path: '/api/v1/whatsapp/messages/attachments/presign',
    summary: 'Generate presigned S3 upload parameters for a WhatsApp message attachment',
    request: {
      body: { content: { 'application/json': { schema: presignWhatsAppAttachmentSchema } } },
    },
    responses: { 201: successResponse(z.unknown()), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'get',
    path: '/api/v1/whatsapp/messages/{id}/attachments',
    summary: 'List attachments on a policy-visible WhatsApp message',
    request: { params: inboxParams },
    responses: { 200: successResponse(z.array(z.unknown())), ...inboxErrors },
  });
  registry.registerPath({
    ...inbox,
    method: 'get',
    path: '/api/v1/whatsapp/messages/{id}/attachments/{attachmentId}/download',
    summary: 'Generate presigned download URL for a WhatsApp message attachment',
    request: { params: whatsAppAttachmentParamsSchema },
    responses: { 200: successResponse(z.unknown()), ...inboxErrors },
  });
}
