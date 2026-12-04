import { z } from 'zod';

import {
  whatsAppConversationStatusEnum,
  whatsAppTemplateCategoryEnum,
  whatsAppTemplateStatusEnum,
} from '@/db/schema/enums';

export const WHATSAPP_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/3gpp',
  'audio/aac',
  'audio/mp4',
  'audio/mpeg',
  'audio/amr',
  'audio/ogg',
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const WHATSAPP_SAFE_INLINE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const WHATSAPP_MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const whatsAppIdParamsSchema = z.object({ id: z.string().uuid() });
export const whatsAppAttachmentParamsSchema = z.object({
  id: z.string().uuid(),
  attachmentId: z.string().uuid(),
});
export const whatsAppAccountIdParamsSchema = z.object({ accountId: z.string().uuid() });
export const presignWhatsAppAttachmentSchema = z.object({
  conversationId: z.string().uuid().optional(),
  to: z.string().trim().min(7).max(30).optional(),
  filename: z.string().trim().min(1).max(255),
  mimeType: z.enum(WHATSAPP_ALLOWED_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(WHATSAPP_MAX_ATTACHMENT_BYTES),
});
export const downloadWhatsAppAttachmentQuerySchema = z.object({
  disposition: z.enum(['inline', 'attachment']).default('attachment'),
});
export const whatsAppPaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export const listConversationsSchema = whatsAppPaginationSchema.extend({
  status: z.enum(whatsAppConversationStatusEnum.enumValues).optional(),
});
export const listContactsSchema = whatsAppPaginationSchema.extend({
  search: z.string().trim().max(100).optional(),
});
export const createContactSchema = z.object({
  phoneNumber: z.string().trim().min(7).max(30),
  displayName: z.string().trim().max(200).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
});
export const listMessagesSchema = whatsAppPaginationSchema.extend({
  contactId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  phoneNumberId: z.string().max(100).optional(),
});

export const listTemplatesSchema = z.object({
  category: z.enum(whatsAppTemplateCategoryEnum.enumValues).optional(),
  status: z.enum(whatsAppTemplateStatusEnum.enumValues).optional(),
  language: z.string().trim().max(30).optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const onboardingSessionSchema = z.object({ wabaId: z.string().min(1).max(100).optional() });

export const completeOnboardingSchema = z.object({
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  state: z.string().min(1, 'State is required'),
  code: z.string().optional(),
  accessToken: z.string().optional(),
  wabaId: z.string().min(1, 'WABA ID is required'),
  phoneNumberId: z.string().optional(),
  displayName: z.string().optional(),
});

export const updatePhoneNumberSchema = z.object({
  isEnabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export const templateComponentParameterSchema = z.object({
  type: z.enum(['text', 'currency', 'date_time', 'image', 'document', 'video']),
  text: z.string().optional(),
  image: z.object({ link: z.string().optional(), id: z.string().optional() }).optional(),
  document: z
    .object({
      link: z.string().optional(),
      id: z.string().optional(),
      filename: z.string().optional(),
    })
    .optional(),
  video: z.object({ link: z.string().optional(), id: z.string().optional() }).optional(),
});

export const templateComponentInputSchema = z.object({
  type: z.enum(['header', 'body', 'button']),
  sub_type: z.enum(['quick_reply', 'url']).optional(),
  index: z.number().int().optional(),
  parameters: z.array(templateComponentParameterSchema),
});

export const createTemplateSchema = z.object({
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  name: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[a-z0-9_]+$/, 'Template name must be lowercase alphanumeric with underscores'),
  category: z.enum(['AUTHENTICATION', 'UTILITY', 'MARKETING']),
  language: z.string().default('en'),
  components: z.array(z.record(z.string(), z.unknown())),
});

export const updateTemplateSchema = z.object({
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  category: z.enum(['AUTHENTICATION', 'UTILITY', 'MARKETING']).optional(),
  components: z.array(z.record(z.string(), z.unknown())).optional(),
});

export const sendTemplateMessageSchema = z.object({
  phoneNumberId: z.string().optional(),
  to: z.string().min(7, 'Recipient phone number is required'),
  template: z.object({
    name: z.string().min(1),
    language: z.string().default('en'),
    components: z.array(templateComponentInputSchema).optional(),
  }),
  idempotencyKey: z.string().optional(),
});

export const sendTextMessageSchema = z.object({
  phoneNumberId: z.string().optional(),
  to: z.string().min(7, 'Recipient phone number is required'),
  text: z.string().min(1).max(4096),
  previewUrl: z.boolean().optional(),
  idempotencyKey: z.string().optional(),
});

export const sendMediaMessageSchema = z.object({
  phoneNumberId: z.string().optional(),
  to: z.string().min(7, 'Recipient phone number is required'),
  type: z.enum(['image', 'document', 'video', 'audio']),
  media: z
    .object({
      id: z.string().optional(),
      link: z.string().url().optional(),
      attachmentKey: z.string().min(1).max(512).optional(),
      caption: z.string().optional(),
      filename: z.string().optional(),
    })
    .refine((m) => Boolean(m.id || m.link || m.attachmentKey), {
      message: 'Provide media id, link, or attachmentKey',
    }),
  idempotencyKey: z.string().optional(),
});

export const sendOtpSchema = z.object({
  phoneNumber: z.string().min(7, 'Phone number is required'),
  purpose: z
    .enum(['LOGIN', 'SIGNUP', 'PHONE_VERIFICATION', 'PASSWORD_RESET', 'SENSITIVE_ACTION'])
    .default('LOGIN'),
});

export const verifyOtpSchema = z.object({
  phoneNumber: z.string().min(7, 'Phone number is required'),
  purpose: z
    .enum(['LOGIN', 'SIGNUP', 'PHONE_VERIFICATION', 'PASSWORD_RESET', 'SENSITIVE_ACTION'])
    .default('LOGIN'),
  code: z.string().length(6, 'Verification code must be 6 digits'),
});

export const conversationReplySchema = z.object({
  text: z.string().min(1).max(4096),
});

export const conversationAssignmentSchema = z
  .object({
    assignedMemberId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().nullable().optional(),
    staffId: z.string().uuid().nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    shiftId: z.string().uuid().nullable().optional(),
  })
  .refine(
    (data) =>
      data.assignedMemberId !== undefined ||
      data.memberId !== undefined ||
      data.staffId !== undefined,
    { message: 'Provide assignedMemberId, memberId, or staffId' },
  );

export const contactConsentSchema = z.object({
  purpose: z.enum(['AUTHENTICATION', 'TRANSACTIONAL', 'MARKETING']),
  status: z.enum(['OPTED_IN', 'OPTED_OUT']),
  consentSource: z.string().trim().min(1).max(200).default('ADMIN'),
});

export const createCampaignSchema = z.object({
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(255),
  templateId: z.string().uuid(),
  phoneNumberId: z.string().trim().min(1).optional(),
  recipients: z
    .array(
      z.object({
        phoneNumber: z.string().min(7),
        displayName: z.string().optional(),
        parameters: z.record(z.string(), z.string()).optional(),
      }),
    )
    .min(1, 'At least one recipient is required'),
});

export const scheduleCampaignSchema = z.object({
  scheduledAt: z.string().datetime().optional(),
});
