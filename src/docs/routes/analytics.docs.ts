import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import {
  analyticsOverviewQueryDto,
  analyticsTimeSeriesDto,
  createReportDefinitionDto,
  listActivityQueryDto,
  listUsageQueryDto,
  recordUsageEventDto,
  reportIdParamDto,
} from '@/modules/analytics/analytics.dto';
import { platformSummaryResponseDto } from '@/modules/platform/platform-summary.dto';

/**
 * Registers analytics docs.
 */
export function registerAnalyticsDocs(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/platform/metrics/summary',
    tags: ['Platform metrics'],
    security: [{ [bearerAuth.name]: [] }],
    summary: 'Policy-scoped operations summary',
    description:
      'Platform staff authentication and tenants:read required. Every count and event query applies its source permission and record policy. Unavailable sections are null. Database operations are scoped to visible workspaces. No cross-staff aggregate cache is used.',
    responses: {
      200: successResponse(platformSummaryResponseDto),
      401: errorResponse('Staff authentication required'),
      403: errorResponse('Workspace read permission required'),
    },
  });
  const tenant = z.object({ tenantId: z.string().uuid() });
  const activity = z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    actorMemberId: z.string().uuid().nullable(),
    departmentId: z.string().uuid().nullable(),
    shiftId: z.string().uuid().nullable(),
    entityType: z.string(),
    verb: z.string(),
    summary: z.string(),
    createdAt: z.string(),
  });
  const telemetry = {
    tags: ['Analytics'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'RBAC and PBAC are both required. Activity is scoped by actor and organization; historical missing scopes are not inferred. Usage rollups are workspace aggregates scoped by meter/unit, not actor. Overview file totals and recent activity retain their independent read policies; HTTP overview results are not reused across actors.',
  };
  const telemetryErrors = {
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Permission or policy denied'),
  };
  registry.registerPath({
    ...telemetry,
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/analytics/timeseries',
    summary: 'Read daily UTC analytics buckets',
    description:
      'File and WhatsApp totals retain their own read policies. API requests and sent emails use the api.requests and emails.sent usage meters. Unavailable series are null.',
    request: { params: tenant, query: analyticsOverviewQueryDto },
    responses: { 200: successResponse(analyticsTimeSeriesDto), ...telemetryErrors },
  });
  registry.registerPath({
    ...telemetry,
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/activity',
    summary: 'List policy-visible activity',
    request: { params: tenant, query: listActivityQueryDto },
    responses: { 200: successResponse(z.array(activity)), ...telemetryErrors },
  });
  registry.registerPath({
    ...telemetry,
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/usage',
    summary: 'Read scoped daily usage meters',
    request: { params: tenant, query: listUsageQueryDto },
    responses: {
      200: successResponse(
        z.array(
          z.object({ meter: z.string(), date: z.string(), quantity: z.number(), unit: z.string() }),
        ),
      ),
      ...telemetryErrors,
    },
  });
  registry.registerPath({
    ...telemetry,
    method: 'post',
    path: '/api/v1/tenants/{tenantId}/usage',
    summary: 'Record usage with usage:create and usage create policy',
    request: {
      params: tenant,
      body: { content: { 'application/json': { schema: recordUsageEventDto } } },
    },
    responses: { 201: successResponse(z.unknown()), ...telemetryErrors },
  });
  registry.registerPath({
    ...telemetry,
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/analytics/overview',
    summary: 'Read overview with scoped source totals',
    request: { params: tenant, query: analyticsOverviewQueryDto },
    responses: { 200: successResponse(z.unknown()), ...telemetryErrors },
  });
  const definition = registry.register(
    'ReportDefinition',
    createReportDefinitionDto.extend({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      createdByMemberId: z.string().uuid().nullable(),
      departmentId: z.string().uuid().nullable(),
      shiftId: z.string().uuid().nullable(),
      canRun: z.boolean().optional(),
    }),
  );
  const run = registry.register(
    'ReportRun',
    z.object({
      id: z.string().uuid(),
      definitionId: z.string().uuid(),
      tenantId: z.string().uuid(),
      status: z.string(),
      rowCount: z.number(),
      downloadUrl: z.string().nullable(),
      requestedByMemberId: z.string().uuid().nullable(),
    }),
  );
  const common = {
    tags: ['Reports'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Tenant RBAC and reports PBAC are both required. Definition scope applies to run history. Export requires reports:run plus the data source read permissions; FILES exports also apply file read policy. Stored download URLs are hidden for other requesters and after authorization changes. Legacy unowned runs remain visible only through authorized privileged access.',
  };
  const errors = {
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Permission or policy denied'),
    404: errorResponse('Report not found'),
  };
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/reports/definitions',
    summary: 'List policy-visible report definitions',
    request: { params: tenant },
    responses: { 200: successResponse(z.array(definition)), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/tenants/{tenantId}/reports/definitions',
    summary: 'Create a scoped report definition',
    request: {
      params: tenant,
      body: { content: { 'application/json': { schema: createReportDefinitionDto } } },
    },
    responses: { 201: successResponse(definition), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/tenants/{tenantId}/reports/definitions/{id}/run',
    summary: 'Export an authorized report',
    request: { params: tenant.merge(reportIdParamDto) },
    responses: { 202: successResponse(run), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/tenants/{tenantId}/reports/runs',
    summary: 'List scoped report runs and authorized downloads',
    request: { params: tenant },
    responses: { 200: successResponse(z.array(run)), ...errors },
  });
}
