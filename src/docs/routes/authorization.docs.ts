import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import { assignmentBodyDto, entityParamsDto } from '@/modules/organization/org.dto';

/** Authorization metadata and assignment endpoints share the runtime contracts. */
export function registerAuthorizationDocs(registry: OpenAPIRegistry): void {
  const attribute = z.object({
    name: z.string(),
    path: z.string(),
    type: z.string(),
    description: z.string(),
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/platform/policies/registry',
    tags: ['Platform policies'],
    summary: 'List platform resources with trusted record and SQL policy enforcement',
    description:
      'Requires platform_roles:read. Conditional policies support these resources; other platform permissions retain unconditional policies. actor.userId identifies the staff record. Client-supplied record attributes are never trusted.',
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(
        z.object({
          resources: z.array(
            z.object({
              resource: z.string(),
              displayName: z.string(),
              description: z.string(),
              actions: z.array(z.string()),
              attributes: z.array(attribute),
            }),
          ),
          operators: z.array(
            z.object({
              operator: z.string(),
              description: z.string(),
              supportedTypes: z.array(z.string()),
            }),
          ),
        }),
      ),
      403: errorResponse('Missing permission or denied by platform policy'),
      429: errorResponse('Rate limit exceeded'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/org/assignments/{entityType}/{entityId}/access',
    tags: ['Organization'],
    summary: 'Resolve assignment controls against a trusted workspace record',
    description:
      'Requires hierarchy:read, org:read policy and target resource read access. canManage additionally checks hierarchy:update, target mutation permission, org:update policy and the record mutation policy. Unavailable optional modules are rejected.',
    security: [{ [bearerAuth.name]: [] }],
    request: { params: entityParamsDto },
    responses: {
      200: successResponse(z.object({ canManage: z.boolean() })),
      403: errorResponse('Record access denied'),
      404: errorResponse('Workspace record not found'),
      429: errorResponse('Rate limit exceeded'),
    },
  });
  for (const method of ['post', 'delete'] as const)
    registry.registerPath({
      method,
      path: '/api/v1/org/assignments',
      tags: ['Organization'],
      summary:
        method === 'post' ? 'Assign a member to a workspace record' : 'Remove a record assignment',
      description:
        'Requires hierarchy:update, org:update policy, target resource mutation permission and record policy. Files and folders require files:share; leads require leads:reassign. Security mutations are audited. Record type identifiers other than Lead preserve the existing policy template resource identifiers.',
      security: [{ [bearerAuth.name]: [] }],
      request: { body: { content: { 'application/json': { schema: assignmentBodyDto } } } },
      responses: {
        [method === 'post' ? 201 : 200]: successResponse(z.unknown()),
        400: errorResponse('Invalid assignment or inactive assignee'),
        403: errorResponse('Record mutation denied'),
        404: errorResponse('Workspace record not found'),
      },
    });
}
