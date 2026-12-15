import { z } from 'zod';

import { ASSIGNMENT_ENTITY_TYPES } from './assignments/assignment-targets';

const timeHHMM = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM 24-hour format');

export const listOrgRecordsDto = z.object({
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type ListOrgRecordsDto = z.infer<typeof listOrgRecordsDto>;

export const departmentIdParamDto = z.object({
  departmentId: z.string().uuid(),
});

export const shiftIdParamDto = z.object({
  shiftId: z.string().uuid(),
});

export const memberIdParamDto = z.object({
  memberId: z.string().uuid(),
});

export const entityTypeParamsDto = z.object({
  entityType: z.enum(ASSIGNMENT_ENTITY_TYPES),
});

export const entityParamsDto = z.object({
  entityType: z.enum(ASSIGNMENT_ENTITY_TYPES),
  entityId: z.string().uuid(),
});

export const createDepartmentDto = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().max(40).optional().nullable(),
  parentId: z.string().uuid().optional().nullable(),
});
export type CreateDepartmentDto = z.infer<typeof createDepartmentDto>;

export const updateDepartmentDto = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  code: z.string().trim().max(40).optional().nullable(),
  parentId: z.string().uuid().optional().nullable(),
});
export type UpdateDepartmentDto = z.infer<typeof updateDepartmentDto>;

export const createShiftDto = z.object({
  name: z.string().trim().min(1).max(120),
  startTime: timeHHMM,
  endTime: timeHHMM,
  timezone: z.string().trim().min(1).max(64).default('UTC'),
});
export type CreateShiftDto = z.infer<typeof createShiftDto>;

export const updateShiftDto = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  startTime: timeHHMM.optional(),
  endTime: timeHHMM.optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
});
export type UpdateShiftDto = z.infer<typeof updateShiftDto>;

export const geoScopeItemDto = z.object({
  geoLevel: z.coerce.number().int().min(1).max(10),
  geoEntityId: z.coerce.number().int().positive(),
  includeChildren: z.boolean().default(true),
});
export type GeoScopeItemDto = z.infer<typeof geoScopeItemDto>;

export const updateMemberScopesDto = z.object({
  departmentIds: z.array(z.string().uuid()).optional(),
  shiftIds: z.array(z.string().uuid()).optional(),
  geoScopes: z.array(geoScopeItemDto).optional(),
});
export type UpdateMemberScopesDto = z.infer<typeof updateMemberScopesDto>;

export const updateTenantGeoAccessDto = z.object({
  items: z.array(geoScopeItemDto),
});
export type UpdateTenantGeoAccessDto = z.infer<typeof updateTenantGeoAccessDto>;

export const setManagerDto = z.object({
  managerMemberId: z.string().uuid().nullable(),
});
export type SetManagerDto = z.infer<typeof setManagerDto>;

export const assignmentBodyDto = z.object({
  entityType: z.enum(ASSIGNMENT_ENTITY_TYPES),
  entityId: z.string().uuid(),
  assigneeMemberId: z.string().uuid(),
});
export type AssignmentBodyDto = z.infer<typeof assignmentBodyDto>;
