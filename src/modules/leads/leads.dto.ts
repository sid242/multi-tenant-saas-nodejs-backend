import { z } from 'zod';

export const leadStatusSchema = z.enum([
  'new',
  'contacted',
  'qualified',
  'proposal',
  'won',
  'lost',
]);

export const createLeadDto = z.object({
  departmentScopeId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  countryGeoId: z.number().int().positive().nullable().optional(),
  stateGeoId: z.number().int().positive().nullable().optional(),
  districtGeoId: z.number().int().positive().nullable().optional(),
  localityGeoId: z.number().int().positive().nullable().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  name: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().max(30).optional(),
  company: z.string().max(100).optional(),
  status: leadStatusSchema.default('new'),
  value: z.coerce.number().int().min(0).default(0),
  valueMinor: z.coerce.number().int().min(0).optional(),
  assignedMemberId: z.string().uuid().optional(),
  isConfidential: z.boolean().default(false),
  notes: z.string().max(2000).optional(),
});

export type CreateLeadDto = z.infer<typeof createLeadDto>;

export const updateLeadDto = z
  .object({
    departmentScopeId: z.string().uuid().nullable().optional(),
    shiftId: z.string().uuid().nullable().optional(),
    countryGeoId: z.number().int().positive().nullable().optional(),
    stateGeoId: z.number().int().positive().nullable().optional(),
    districtGeoId: z.number().int().positive().nullable().optional(),
    localityGeoId: z.number().int().positive().nullable().optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    expectedVersion: z.number().int().positive().optional(),
    name: z.string().min(1).max(100).optional(),
    email: z.string().email().optional(),
    phone: z.string().max(30).optional(),
    company: z.string().max(100).optional(),
    status: leadStatusSchema.optional(),
    value: z.coerce.number().int().min(0).optional(),
    valueMinor: z.coerce.number().int().min(0).optional(),
    assignedMemberId: z.string().uuid().nullable().optional(),
    isConfidential: z.boolean().optional(),
    notes: z.string().max(2000).optional(),
  })
  .transform((data) => {
    const resolvedValue = data.valueMinor ?? data.value;
    return resolvedValue !== undefined
      ? { ...data, value: resolvedValue, valueMinor: resolvedValue }
      : data;
  });

export type UpdateLeadDto = z.infer<typeof updateLeadDto>;

export const leadIdParamDto = z.object({
  leadId: z.string().uuid(),
});

export type LeadIdParamDto = z.infer<typeof leadIdParamDto>;

export const bulkLeadStatusDto = z
  .object({
    leadIds: z.array(z.string().uuid()).min(1).max(100),
    status: leadStatusSchema,
  })
  .strict();

export type BulkLeadStatusDto = z.infer<typeof bulkLeadStatusDto>;

export const bulkLeadDeleteDto = z
  .object({
    leadIds: z.array(z.string().uuid()).min(1).max(100),
  })
  .strict();

export type BulkLeadDeleteDto = z.infer<typeof bulkLeadDeleteDto>;

export const leadFiltersDto = z.object({
  departmentScopeId: z.string().uuid().optional(),
  shiftId: z.string().uuid().optional(),
  countryGeoId: z.coerce.number().int().positive().optional(),
  stateGeoId: z.coerce.number().int().positive().optional(),
  districtGeoId: z.coerce.number().int().positive().optional(),
  localityGeoId: z.coerce.number().int().positive().optional(),
  status: leadStatusSchema.optional(),
  assignedMemberId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
});

export const listLeadsQueryDto = leadFiltersDto.extend({
  sortBy: z.enum(['createdAt', 'updatedAt', 'name', 'value']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export type ListLeadsQueryDto = z.infer<typeof listLeadsQueryDto>;
export type LeadFilters = z.infer<typeof leadFiltersDto>;

export const leadSummaryRowDto = z.object({
  status: leadStatusSchema,
  currency: z.string().nullable(),
  count: z.number().int().nonnegative(),
  valueMinor: z.number().int(),
});
