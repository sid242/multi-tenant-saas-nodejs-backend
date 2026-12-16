import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import {
  createLeadDto,
  leadFiltersDto,
  leadIdParamDto,
  leadSummaryRowDto,
  listLeadsQueryDto,
  updateLeadDto,
} from '@/modules/leads/leads.dto';

/**
 * Registers leads docs.
 */
export function registerLeadsDocs(registry: OpenAPIRegistry): void {
  const lead = registry.register(
    'Lead',
    createLeadDto.extend({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      departmentScopeId: z.string().uuid().nullable(),
      shiftId: z.string().uuid().nullable(),
      countryGeoId: z.number().nullable(),
      stateGeoId: z.number().nullable(),
      districtGeoId: z.number().nullable(),
      localityGeoId: z.number().nullable(),
      departmentName: z.string().nullable().optional(),
      shiftName: z.string().nullable().optional(),
      countryName: z.string().nullable().optional(),
      stateName: z.string().nullable().optional(),
      districtName: z.string().nullable().optional(),
      localityName: z.string().nullable().optional(),
      currency: z.string().nullable(),
      phone: z.string().nullable(),
      company: z.string().nullable(),
      notes: z.string().nullable(),
      assignedMemberId: z.string().uuid().nullable(),
      version: z.number().int().nullable(),
      createdByMemberId: z.string().uuid().nullable(),
      updatedByMemberId: z.string().uuid().nullable(),
      canUpdate: z.boolean().optional(),
      canDelete: z.boolean().optional(),
      canReassign: z.boolean().optional(),
      canSetConfidential: z.boolean().optional(),
      createdAt: z.string().datetime(),
      updatedAt: z.string().datetime(),
    }),
  );
  const common = {
    tags: ['Leads'],
    security: [{ [bearerAuth.name]: [] }],
    description:
      'Requires the leads optional module and tenant PBAC policy. OWNER bypasses PBAC; write bypasses are audited. Structured departmentScopeId, shiftId, and geo fields control organization and geographic PBAC scoping. Value is stored in minor currency units.',
  };
  const errors = {
    400: errorResponse('Invalid input or assignee'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Workspace policy denies access'),
    404: errorResponse('Lead not found'),
  };
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/leads/summary',
    summary: 'Summarize policy-visible leads by stage and currency',
    request: { query: leadFiltersDto },
    responses: { 200: successResponse(z.array(leadSummaryRowDto)), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/leads',
    summary: 'List policy-visible leads',
    request: { query: listLeadsQueryDto },
    responses: {
      200: successResponse(z.array(lead), 'Scoped leads with pagination totals in meta'),
      ...errors,
    },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/leads',
    summary: 'Create a lead',
    request: { body: { content: { 'application/json': { schema: createLeadDto } } } },
    responses: { 201: successResponse(lead), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/leads/{leadId}',
    summary: 'Read a policy-visible lead',
    request: { params: leadIdParamDto },
    responses: { 200: successResponse(lead), ...errors },
  });
  registry.registerPath({
    ...common,
    method: 'patch',
    path: '/api/v1/leads/{leadId}',
    summary: 'Update a lead and validate proposed scope',
    request: {
      params: leadIdParamDto,
      body: { content: { 'application/json': { schema: updateLeadDto } } },
    },
    responses: {
      200: successResponse(lead),
      409: errorResponse('Version conflict; reload the record before saving'),
      ...errors,
    },
  });
  registry.registerPath({
    ...common,
    method: 'delete',
    path: '/api/v1/leads/{leadId}',
    summary: 'Delete a lead',
    request: { params: leadIdParamDto },
    responses: { 200: successResponse(z.null()), ...errors },
  });
}
