import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import { enableTwoFactorDto } from '@/modules/identity/auth/auth.dto';
import {
  completeStaffPasswordResetDto,
  loginStaffDto,
  resetStaffPasswordDto,
} from '@/modules/platform/platform.dto';

/**
 * Registers platform auth docs.
 */
export function registerPlatformAuthDocs(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/platform/tenants/{id}',
    tags: ['Platform workspaces'],
    summary: 'Inspect a policy-visible workspace, modules and evaluated feature flags',
    description:
      'Requires tenants:read. Feature flag evaluations are null without feature_flags:read and are independently policy-scoped. Existing workspace, billing and branding fields remain part of the response.',
    security: [{ [bearerAuth.name]: [] }],
    request: { params: z.object({ id: z.string().uuid() }) },
    responses: {
      200: successResponse(
        z
          .object({
            id: z.string().uuid(),
            name: z.string(),
            slug: z.string(),
            status: z.string(),
            databaseMode: z.string(),
            modules: z.array(
              z.object({ key: z.string(), name: z.string(), isEnabled: z.boolean() }),
            ),
            featureFlags: z
              .array(z.object({ key: z.string(), name: z.string(), value: z.unknown() }))
              .nullable(),
          })
          .passthrough(),
      ),
      403: errorResponse('Workspace or feature scope is not permitted'),
      404: errorResponse('Workspace not found'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/auth/login',
    tags: ['Platform authentication'],
    summary: 'Start a staff MFA challenge or restricted five-minute enrollment',
    request: { body: { content: { 'application/json': { schema: loginStaffDto } } } },
    responses: {
      200: successResponse(
        z.union([
          z.object({ enrollmentRequired: z.literal(true) }),
          z.object({
            twoFactorRequired: z.literal(true),
            challengeToken: z.string(),
            method: z.literal('totp'),
          }),
        ]),
      ),
      401: errorResponse('Invalid credentials or account lockout'),
      429: errorResponse('Authentication request limit exceeded'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/auth/2fa/setup',
    tags: ['Platform authentication'],
    summary:
      'Set up staff authenticator with a restricted enrollment token or authenticated staff session',
    security: [{ bearerAuth: [] }],
    responses: {
      200: successResponse(z.object({ secret: z.string(), otpauthUri: z.string() })),
      401: errorResponse('Enrollment session invalid or expired'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/auth/2fa/enable',
    tags: ['Platform authentication'],
    summary: 'Enable mandatory staff MFA and return single-use recovery codes',
    security: [{ bearerAuth: [] }],
    request: { body: { content: { 'application/json': { schema: enableTwoFactorDto } } } },
    responses: {
      200: successResponse(z.object({ recoveryCodes: z.array(z.string()), message: z.string() })),
      400: errorResponse('Invalid or replayed authenticator code'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/auth/logout',
    tags: ['Platform authentication'],
    summary: 'Revoke the current durable staff session',
    security: [{ bearerAuth: [] }],
    responses: {
      200: successResponse(z.object({ success: z.boolean() })),
      401: errorResponse('Session already expired or revoked'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/staff/{id}/reset-password',
    tags: ['Platform authentication'],
    summary:
      'Send an authorized staff member a single-use reset link; requires a fresh actor MFA code',
    security: [{ bearerAuth: [] }],
    request: {
      params: z.object({ id: z.string().uuid() }),
      body: { content: { 'application/json': { schema: resetStaffPasswordDto } } },
    },
    responses: {
      200: successResponse(z.object({ message: z.string() })),
      403: errorResponse('Self reset, insufficient grant authority or missing MFA'),
      429: errorResponse('Security operation rate limit exceeded'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/auth/password-reset/complete',
    tags: ['Platform authentication'],
    summary: 'Atomically consume an emailed staff reset token and set a strong password',
    request: {
      body: { content: { 'application/json': { schema: completeStaffPasswordResetDto } } },
    },
    responses: {
      200: successResponse(z.object({ message: z.string() })),
      400: errorResponse('Reset token invalid, expired or already used'),
      403: errorResponse('Staff account is inactive'),
    },
  });
}
