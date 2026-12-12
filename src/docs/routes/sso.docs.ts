import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import { ssoBreakGlassDto, ssoDomainDto, ssoDomainParamDto } from '@/modules/identity/sso/sso.dto';

/**
 * Registers sso docs.
 */
export function registerSsoDocs(registry: OpenAPIRegistry): void {
  const domain = z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    domain: z.string(),
    verificationToken: z.string(),
    verifiedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
  });
  const base = '/api/v1/tenants/{tenantId}/sso/domains';
  const tenantParam = z.object({ tenantId: z.string().uuid() });
  const errors = {
    400: errorResponse('Invalid domain or DNS challenge'),
    401: errorResponse('Authentication required'),
    403: errorResponse('Tenant update permission required'),
    404: errorResponse('Domain not found'),
    409: errorResponse('Domain already verified by another workspace'),
    429: errorResponse('Rate limit exceeded'),
  };
  registry.registerPath({
    method: 'put',
    path: '/api/v1/tenants/{tenantId}/sso/break-glass',
    tags: ['SSO'],
    summary: 'Update the active workspace owner password bypass',
    description:
      'Requires tenant update permission and active OWNER membership. Audits SSO_BREAK_GLASS_UPDATED.',
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: tenantParam,
      body: { content: { 'application/json': { schema: ssoBreakGlassDto } } },
    },
    responses: { 200: successResponse(z.object({ enabled: z.boolean() })), ...errors },
  });
  registry.registerPath({
    method: 'get',
    path: base,
    tags: ['SSO'],
    summary: 'List owned SSO domain challenges (tenant update permission)',
    security: [{ [bearerAuth.name]: [] }],
    request: { params: tenantParam },
    responses: { 200: successResponse(z.array(domain)), ...errors },
  });
  registry.registerPath({
    method: 'post',
    path: base,
    tags: ['SSO'],
    summary: 'Create a DNS TXT ownership challenge',
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: tenantParam,
      body: { content: { 'application/json': { schema: ssoDomainDto } } },
    },
    responses: { 201: successResponse(domain), ...errors },
  });
  registry.registerPath({
    method: 'post',
    path: `${base}/{domainId}/verify`,
    tags: ['SSO'],
    summary: 'Verify _foundation-sso TXT record and claim exclusive ownership',
    security: [{ [bearerAuth.name]: [] }],
    request: { params: ssoDomainParamDto },
    responses: { 200: successResponse(domain), ...errors },
  });
  registry.registerPath({
    method: 'delete',
    path: `${base}/{domainId}`,
    tags: ['SSO'],
    summary: 'Remove domain ownership; unverified domains cannot sign in',
    security: [{ [bearerAuth.name]: [] }],
    request: { params: ssoDomainParamDto },
    responses: { 200: successResponse(z.object({ removed: z.boolean() })), ...errors },
  });
}
