import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { errorResponse, successResponse } from '@/docs/helpers';

/**
 * Registers public api docs.
 * @param registry - Input parameter.
 */
export function registerPublicApiDocs(registry: OpenAPIRegistry): void {
  const key = registry.registerComponent('securitySchemes', 'PublicApiKey', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'sk_live_*',
    description: 'Workspace API key, with the permission scope required by the endpoint.',
  });
  const security = [{ [key.name]: [] }];
  const errors = {
    400: errorResponse('Invalid request'),
    401: errorResponse('API key required'),
    403: errorResponse('Scope or workspace access denied'),
    429: errorResponse('API key rate limit exceeded'),
  };
  registry.registerPath({
    method: 'get',
    path: '/v1/members',
    tags: ['Public API'],
    security,
    summary: 'List active members with members:read; excludes private profile fields',
    responses: {
      200: successResponse(
        z.array(
          z.object({
            id: z.string().uuid(),
            userId: z.string().uuid(),
            displayName: z.string().nullable(),
            status: z.literal('ACTIVE'),
            joinedAt: z.string().datetime(),
          }),
        ),
      ),
      ...errors,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/v1/files',
    tags: ['Public API'],
    security,
    summary: 'List workspace files with files:read',
    request: {
      query: z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
    },
    responses: {
      200: successResponse(z.array(z.object({ id: z.string().uuid() }).passthrough())),
      ...errors,
    },
  });
}
