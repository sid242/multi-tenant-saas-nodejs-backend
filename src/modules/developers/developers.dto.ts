import { z } from 'zod';

import { env } from '@/config/env';
import { isValidIpRange } from '@/lib/client-ip';

export const API_KEY_SCOPES = [
  '*',
  'tenants:read',
  'members:read',
  'files:read',
  'files:write',
  'analytics:read',
  'usage:read',
  'reports:read',
  'leads:read',
  'leads:write',
  'webhooks:read',
  'webhooks:write',
  'webhooks:manage',
  'audit:read',
] as const;

export const createApiKeyDto = z.object({
  name: z.string().trim().min(1, 'API key name is required').max(50),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1, 'At least one permission scope is required'),
  expiresInDays: z.number().int().min(1).max(365).optional().default(90),
  rateLimitPerMin: z.number().int().min(10).max(1000).optional().default(60),
  allowedIps: z
    .array(z.string().trim().refine(isValidIpRange, 'Use a valid IP address or CIDR range'))
    .max(100)
    .optional()
    .default([]),
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
});

export type CreateApiKeyDto = z.infer<typeof createApiKeyDto>;

export const listApiKeysQueryDto = z.object({
  status: z.enum(['active', 'revoked', 'expired', 'all']).optional().default('active'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListApiKeysQueryDto = z.infer<typeof listApiKeysQueryDto>;

export const apiKeyIdParamDto = z.object({
  keyId: z.string().uuid(),
});

export type ApiKeyIdParamDto = z.infer<typeof apiKeyIdParamDto>;

export const WEBHOOK_SUPPORTED_EVENTS = [
  'member.created',
  'member.updated',
  'member.removed',
  'invitation.accepted',
  'role.changed',
  'file.uploaded',
  'file.deleted',
  'subscription.changed',
  'invoice.paid',
  'invoice.failed',
  'domain.verified',
] as const;

const webhookUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid HTTPS URL')
  .refine((value) => {
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:') return true;
      return env.NODE_ENV !== 'production' && parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Webhook URL must use HTTPS in production');

export const createWebhookEndpointDto = z.object({
  url: webhookUrlSchema,
  description: z.string().trim().max(200).optional(),
  events: z.array(z.string().trim()).min(1, 'Select at least one event type'),
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
});

export type CreateWebhookEndpointDto = z.infer<typeof createWebhookEndpointDto>;

export const updateWebhookEndpointDto = z.object({
  url: webhookUrlSchema.optional(),
  description: z.string().trim().max(200).optional(),
  events: z.array(z.string().trim()).min(1).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
});

export type UpdateWebhookEndpointDto = z.infer<typeof updateWebhookEndpointDto>;

export const webhookEndpointIdParamDto = z.object({
  endpointId: z.string().uuid(),
});

export type WebhookEndpointIdParamDto = z.infer<typeof webhookEndpointIdParamDto>;

export const listDeliveriesQueryDto = z.object({
  httpStatus: z.coerce.number().int().min(100).max(599).optional(),
  status: z.enum(['PENDING', 'SUCCESS', 'FAILED', 'all']).optional().default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListDeliveriesQueryDto = z.infer<typeof listDeliveriesQueryDto>;

export const deliveryIdParamDto = z.object({
  endpointId: z.string().uuid(),
  deliveryId: z.string().uuid(),
});

export type DeliveryIdParamDto = z.infer<typeof deliveryIdParamDto>;
