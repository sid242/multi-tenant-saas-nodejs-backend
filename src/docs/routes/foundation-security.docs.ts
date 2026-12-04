import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { errorResponse, successResponse } from '@/docs/helpers';
import { socketTicketDto } from '@/modules/auth/socket-tickets';
import {
  approvalIdParamsDto,
  requestSupportApprovalDto,
} from '@/modules/platform/support-approvals.service';

/**
 * Registers foundation security docs.
 * @param registry - Input parameter.
 */
export function registerFoundationSecurityDocs(registry: OpenAPIRegistry) {
  const approval = z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    requestedByStaffId: z.string().uuid(),
    kind: z.enum(['STAFF', 'TENANT_CONSENT']),
    scope: z.string(),
    mode: z.string(),
    targetMemberId: z.string().uuid().nullable(),
    reason: z.string(),
    durationMinutes: z.number(),
    approvedAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime(),
    consumedAt: z.string().datetime().nullable(),
  });
  for (const path of ['/api/v1/auth/socket-ticket', '/api/v1/platform/auth/socket-ticket']) {
    registry.registerPath({
      method: 'post',
      path,
      tags: ['Foundation security'],
      summary: 'Issue a single-use, audience-restricted socket ticket valid for 60 seconds',
      security: [{ bearerAuth: [] }],
      request: { body: { content: { 'application/json': { schema: socketTicketDto } } } },
      responses: {
        200: successResponse(z.object({ token: z.string() })),
        401: errorResponse('Underlying session invalid or revoked'),
        429: errorResponse('Connection ticket request limit exceeded'),
      },
    });
  }
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/tenants/{id}/support-approvals',
    tags: ['Foundation security'],
    summary:
      'Request exact-bound support access approval; requires support-start and requested scope permissions',
    security: [{ bearerAuth: [] }],
    request: {
      params: z.object({ id: z.string().uuid() }),
      body: { content: { 'application/json': { schema: requestSupportApprovalDto } } },
    },
    responses: {
      201: successResponse(approval),
      403: errorResponse('Scope exceeds operator permissions'),
      404: errorResponse('Workspace or target member unavailable'),
    },
  });
  for (const surface of ['platform', 'tenant'] as const) {
    const base =
      surface === 'platform'
        ? '/api/v1/platform/support-approvals'
        : '/api/v1/tenants/{tenantId}/support-approvals';
    registry.registerPath({
      method: 'get',
      path: base,
      tags: ['Foundation security'],
      summary:
        surface === 'platform'
          ? 'List own requests and approvable staff requests'
          : 'List workspace consent requests; requires an active workspace owner',
      security: [{ bearerAuth: [] }],
      ...(surface === 'tenant' ? { request: { params: z.object({ tenantId: z.string() }) } } : {}),
      responses: {
        200: successResponse(z.array(approval)),
        403: errorResponse('Approval authority required'),
      },
    });
    registry.registerPath({
      method: 'post',
      path: `${base}/{approvalId}/approve`,
      tags: ['Foundation security'],
      summary:
        surface === 'platform'
          ? 'Approve another operator request; requires tenant_support:approve'
          : 'Approve the exact workspace request as its active owner',
      security: [{ bearerAuth: [] }],
      request: {
        params:
          surface === 'platform'
            ? approvalIdParamsDto
            : approvalIdParamsDto.extend({ tenantId: z.string() }),
      },
      responses: {
        200: successResponse(approval),
        403: errorResponse('Self approval or insufficient authority'),
        404: errorResponse('Request not found in this workspace'),
        409: errorResponse('Request expired, approved or consumed'),
      },
    });
  }
}
