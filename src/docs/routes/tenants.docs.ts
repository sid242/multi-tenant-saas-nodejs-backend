import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import { MEMBER_STATUS, MEMBER_STATUSES } from '@/modules/access/members/member.constants';
import { listOrgRecordsDto } from '@/modules/organization/org.dto';
import { TENANT_STATUS, TENANT_STATUSES } from '@/modules/tenants/tenant.constants';
import {
  addMemberDto,
  createTenantDto,
  executeMemberImportDto,
  offboardMemberDto,
  updateTenantDto,
} from '@/modules/tenants/tenants.dto';

export const TenantSchema = z.object({
  id: z.string().uuid().openapi({ example: 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22' }),
  name: z.string().openapi({ example: 'Acme Corp' }),
  slug: z.string().openapi({ example: 'acme-corp' }),
  status: z.enum(TENANT_STATUSES).openapi({ example: TENANT_STATUS.ACTIVE }),
  plan: z.string().openapi({ example: 'FREE' }),
  createdAt: z.string().datetime().openapi({ example: '2026-01-15T08:30:00.000Z' }),
});

export const TenantMemberSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  status: z.enum(MEMBER_STATUSES),
  joinedAt: z.string().datetime(),
});

/**
 * Registers tenants docs.
 */
export function registerTenantsDocs(registry: OpenAPIRegistry): void {
  const orgCount = z.number().int().nonnegative().nullable();
  registry.registerPath({
    method: 'get',
    path: '/api/v1/org/summary',
    tags: ['Organization'],
    security: [{ [bearerAuth.name]: [] }],
    summary: 'Read permission-scoped organization counts',
    description:
      'A count is null when the caller lacks permission to read that resource. Scoped policies counts active organization policies.',
    responses: {
      200: successResponse(
        z.object({
          departmentCount: orgCount,
          shiftCount: orgCount,
          unassignedMembers: orgCount,
          scopedPolicies: orgCount,
        }),
      ),
      403: errorResponse('Organization summary is restricted'),
    },
  });
  for (const resource of ['departments', 'shifts'] as const) {
    registry.registerPath({
      method: 'get',
      path: '/api/v1/org/' + resource,
      tags: ['Organization'],
      security: [{ [bearerAuth.name]: [] }],
      summary: 'List organization ' + resource,
      description:
        'The full scoped array is returned when page and limit are omitted. Otherwise the response envelope includes pagination metadata.',
      request: { query: listOrgRecordsDto },
      responses: {
        200: successResponse(z.array(z.object({ id: z.uuid(), name: z.string() }).passthrough())),
        403: errorResponse('Organization resource is restricted'),
      },
    });
  }
  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/onboarding',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    summary: 'Read onboarding checklist and action estimates',
    request: { params: z.object({ tenantId: z.uuid() }) },
    responses: {
      200: successResponse(
        z.object({
          steps: z.array(
            z
              .object({
                key: z.string(),
                title: z.string(),
                description: z.string(),
                actionPath: z.string(),
                href: z.string(),
                estimatedMinutes: z.number().int().positive(),
                status: z.enum(['PENDING', 'COMPLETED', 'SKIPPED']),
              })
              .passthrough(),
          ),
          totalCount: z.number(),
          completedCount: z.number(),
          skippedCount: z.number(),
          progressPercent: z.number(),
          isComplete: z.boolean(),
          isDismissed: z.boolean(),
        }),
      ),
      403: errorResponse('Onboarding checklist is restricted'),
    },
  });
  registry.register('Tenant', TenantSchema);
  registry.register('TenantMember', TenantMemberSchema);

  const CreateTenantInput = registry.register('CreateTenantInput', createTenantDto);
  const UpdateTenantInput = registry.register('UpdateTenantInput', updateTenantDto);
  const AddMemberInput = registry.register('AddMemberInput', addMemberDto);
  const MemberImportJob = registry.register(
    'MemberImportJob',
    z.object({
      id: z.string(),
      state: z.enum(['waiting', 'active', 'completed', 'failed']),
      progress: z.number().int().min(0).max(100),
      result: z
        .object({
          totalSubmitted: z.number().int(),
          importedCount: z.number().int(),
          failedCount: z.number().int(),
          results: z.array(
            z.object({
              email: z.string().email(),
              status: z.enum(['IMPORTED', 'FAILED']),
              error: z.string().optional(),
            }),
          ),
        })
        .optional(),
    }),
  );

  registry.registerPath({
    method: 'post',
    path: '/api/v1/tenants/{tenantId}/members/import/jobs',
    summary: 'Queue an idempotent workspace member import',
    description:
      'Requires members:invite. Repeating the same batch returns the existing job while its status is retained.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: z.object({ tenantId: z.string() }),
      body: { content: { 'application/json': { schema: executeMemberImportDto } } },
    },
    responses: {
      202: successResponse(MemberImportJob, 'Import job accepted'),
      400: errorResponse('Validation error'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/members/import/jobs/{jobId}',
    summary: 'Read progress for your workspace import job',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: { params: z.object({ tenantId: z.string(), jobId: z.string() }) },
    responses: {
      200: successResponse(MemberImportJob, 'Import job progress'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      404: errorResponse('Job missing or expired'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/tenants',
    summary: 'Create a new tenant organization',
    description: 'Provisions a new tenant and sets the caller as OWNER with full permissions.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      body: { content: { 'application/json': { schema: CreateTenantInput } } },
    },
    responses: {
      201: successResponse(TenantSchema, 'Tenant created successfully'),
      400: errorResponse('Validation error'),
      401: errorResponse('Unauthorized'),
      409: errorResponse('Tenant slug conflict'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants',
    summary: 'List user tenants',
    description: 'Returns all tenants where the authenticated user is an active member.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(z.array(TenantSchema), 'User tenants list'),
      401: errorResponse('Unauthorized'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}',
    summary: 'Get tenant details',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(TenantSchema, 'Tenant details'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      404: errorResponse('Tenant not found'),
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/tenants/{tenantId}',
    summary: 'Update tenant organization',
    description: 'Updates tenant organization settings such as display name.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      body: { content: { 'application/json': { schema: UpdateTenantInput } } },
    },
    responses: {
      200: successResponse(TenantSchema, 'Tenant updated successfully'),
      400: errorResponse('Validation error'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      404: errorResponse('Tenant not found'),
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/tenants/{tenantId}/slug',
    summary: 'Change tenant workspace slug',
    description:
      'Changes the workspace slug with DNS-label validation and creates a 90-day redirect from the old slug.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: z.object({
        tenantId: z.string().uuid(),
      }),
      body: {
        content: { 'application/json': { schema: z.object({ slug: z.string().min(3).max(63) }) } },
      },
    },
    responses: {
      200: successResponse(TenantSchema, 'Workspace slug updated successfully'),
      400: errorResponse('Validation error'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      404: errorResponse('Tenant not found'),
      409: errorResponse('Slug already in use'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/members',
    summary: 'List tenant members',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(z.array(TenantMemberSchema), 'Tenant members list'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/members/export',
    summary: 'Export tenant members',
    description: 'Exports workspace team members as a CSV or JSON report.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: z.object({
        tenantId: z.string().uuid(),
      }),
      query: z.object({
        status: z.enum([...MEMBER_STATUSES, 'REMOVED', 'ALL']).optional(),
        format: z.enum(['csv', 'json']).default('csv'),
      }),
    },
    responses: {
      200: {
        description: 'CSV file download or JSON list',
        content: {
          'text/csv': { schema: z.string() },
          'application/json': { schema: z.array(TenantMemberSchema) },
        },
      },
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      404: errorResponse('Tenant not found'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/tenants/{tenantId}/members',
    summary: 'Add or invite member to tenant',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      body: { content: { 'application/json': { schema: AddMemberInput } } },
    },
    responses: {
      201: successResponse(TenantMemberSchema, 'Member added successfully'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      409: errorResponse('User already a member'),
    },
  });

  const OffboardMemberInput = registry.register('OffboardMemberInput', offboardMemberDto);

  registry.registerPath({
    method: 'post',
    path: '/api/v1/tenants/{tenantId}/members/{memberId}/offboard',
    summary: 'Offboard a member from tenant',
    description:
      'Offboards a member, revokes active sessions, and optionally reassigns their owned resources to another member.',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: z.object({
        tenantId: z.string().uuid(),
        memberId: z.string().uuid(),
      }),
      body: { content: { 'application/json': { schema: OffboardMemberInput } } },
    },
    responses: {
      200: successResponse(
        z.object({
          message: z.string(),
          member: TenantMemberSchema,
          reassignedFilesCount: z.number(),
        }),
        'Member successfully offboarded',
      ),
      400: errorResponse('Bad Request (e.g. Last Owner protection or self-offboarding)'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
      404: errorResponse('Member not found'),
    },
  });

  const TenantSettingsSchema = registry.register(
    'TenantSettings',
    z.object({
      tenantId: z.string().uuid(),
      timezone: z.string().openapi({ example: 'UTC' }),
      locale: z.string().openapi({ example: 'en-US' }),
      currency: z.string().openapi({ example: 'USD' }),
      dateFormat: z.string().openapi({ example: 'YYYY-MM-DD' }),
      timeFormat: z.string().openapi({ example: '24h' }),
      country: z.string().openapi({ example: 'US' }),
      legalName: z.string().nullable().openapi({ example: 'Acme Corp Inc.' }),
      allowedEmailDomains: z.array(z.string()).openapi({ example: ['acme.com'] }),
      autoJoinDomains: z.boolean().openapi({ example: false }),
    }),
  );

  const TenantSecurityPolicySchema = registry.register(
    'TenantSecurityPolicy',
    z.object({
      tenantId: z.string().uuid(),
      requireMfa: z.enum(['ALL', 'ADMINS', 'NONE']).openapi({ example: 'NONE' }),
      passwordMinLength: z.number().openapi({ example: 8 }),
      sessionIdleMinutes: z.number().openapi({ example: 60 }),
      sessionMaxHours: z.number().openapi({ example: 24 }),
      ipAllowlist: z.array(z.string()).openapi({ example: [] }),
      allowedAuthMethods: z.array(z.string()).openapi({ example: ['PASSWORD', 'MAGIC', 'SSO'] }),
      enforceSso: z.boolean().openapi({ example: false }),
      allowSupportAccess: z.boolean().openapi({ example: true }),
    }),
  );

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/settings',
    summary: 'Get workspace typed settings',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(TenantSettingsSchema, 'Tenant settings retrieved'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/tenants/{tenantId}/settings',
    summary: 'Update workspace typed settings',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(TenantSettingsSchema, 'Tenant settings updated'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/settings/security',
    summary: 'Get workspace security policy',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(TenantSecurityPolicySchema, 'Tenant security policy retrieved'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/tenants/{tenantId}/settings/security',
    summary: 'Update workspace security policy',
    tags: ['Tenants'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(TenantSecurityPolicySchema, 'Tenant security policy updated'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden'),
    },
  });
}
