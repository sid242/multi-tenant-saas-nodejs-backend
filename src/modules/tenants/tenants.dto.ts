import { z } from 'zod';

import { normalizeLocale } from '@/lib/i18n';
import { isValidPublicAssetInput, normalizePublicAssetInput } from '@/lib/s3';
import { MEMBER_STATUSES } from '@/modules/access/members/member.constants';

export const RESERVED_SLUGS = [
  'www',
  'api',
  'app',
  'admin',
  'platform',
  'auth',
  'login',
  'register',
  'logout',
  'accept-invite',
  'onboarding',
  'settings',
  'w',
  'static',
  'assets',
  'cdn',
  'mail',
  'smtp',
  'imap',
  'ftp',
  'status',
  'docs',
  'help',
  'support',
  'billing',
  'pricing',
  'dashboard',
  'health',
  'metrics',
] as const;

/**
 * Checks whether reserved slug.
 */
export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug.toLowerCase());
}

export const tenantSlugSchema = z
  .string()
  .trim()
  .min(3, 'Slug must be at least 3 characters long')
  .max(63, 'Slug cannot exceed 63 characters')
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/,
    'Slug must follow DNS label rules (lowercase alphanumeric and hyphens, cannot start or end with hyphen)',
  )
  .refine((s) => s.slice(2, 4) !== '--', {
    message: 'Slug cannot contain double hyphens at index 2-3 (punycode reserved)',
  })
  .refine((s) => !isReservedSlug(s), {
    message: 'This workspace slug is reserved and cannot be used',
  });

export const checkSlugQueryDto = z.object({
  slug: tenantSlugSchema,
});
export type CheckSlugQueryDto = z.infer<typeof checkSlugQueryDto>;

export const checkMemberEmailQueryDto = z.object({
  email: z.string().trim().email(),
});
export type CheckMemberEmailQueryDto = z.infer<typeof checkMemberEmailQueryDto>;

export const createTenantDto = z
  .object({
    name: z.string().trim().min(2).max(100),
    slug: tenantSlugSchema,
  })
  .strict();

export type CreateTenantDto = z.infer<typeof createTenantDto>;

export const updateTenantDto = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    slug: tenantSlugSchema.optional(),
    allowSupportAccess: z.boolean().optional(),
  })
  .strict();

export type UpdateTenantDto = z.infer<typeof updateTenantDto>;

export const changeSlugDto = z
  .object({
    slug: tenantSlugSchema,
  })
  .strict();

export type ChangeSlugDto = z.infer<typeof changeSlugDto>;

export const listMembersQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  q: z.string().trim().optional(),
  status: z.enum([...MEMBER_STATUSES, 'REMOVED', 'ALL']).optional(),
  role: z.string().trim().optional(),
  department: z.string().trim().optional(),
  sortBy: z
    .enum(['name', 'email', 'joinedAt', 'invitedAt', 'lastLoginAt', 'status', 'department'])
    .default('joinedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type ListMembersQueryDto = z.infer<typeof listMembersQueryDto>;

export const exportMembersQueryDto = z.object({
  status: z.enum([...MEMBER_STATUSES, 'REMOVED', 'ALL']).optional(),
  format: z.enum(['csv', 'json']).default('csv'),
});
export type ExportMembersQueryDto = z.infer<typeof exportMembersQueryDto>;

export const addMemberDto = z.object({
  email: z.string().trim().email(),
  role: z.string().trim().min(2).max(50).default('MEMBER'),
  roleId: z.string().uuid().optional(),
  firstName: z.string().trim().max(50).optional(),
  lastName: z.string().trim().max(50).optional(),
  phone: z.string().trim().max(30).optional(),
  memberCode: z.string().trim().max(50).optional(),
  jobTitle: z.string().trim().max(100).optional(),
  department: z.string().trim().max(100).optional(),
  primaryDepartmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  groupIds: z.array(z.string().uuid()).optional(),
  expiresInHours: z.coerce.number().int().min(1).max(168).default(48),
  message: z.string().trim().max(1000).optional(),
});
export type AddMemberDto = z.infer<typeof addMemberDto>;

export const updateMemberDto = z.object({
  phone: z.string().trim().max(30).optional().nullable(),
  memberCode: z.string().trim().max(50).optional().nullable(),
  jobTitle: z.string().trim().max(100).optional().nullable(),
  department: z.string().trim().max(100).optional().nullable(),
  primaryDepartmentId: z.string().uuid().optional().nullable(),
  shiftId: z.string().uuid().optional().nullable(),
  managerMemberId: z.string().uuid().optional().nullable(),
  location: z.string().trim().max(100).optional().nullable(),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'INTERN']).optional().nullable(),
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
  workEmail: z.string().trim().email().optional().nullable(),
  avatarUrl: z
    .string()
    .trim()
    .refine(isValidPublicAssetInput, 'Must be a valid storage path or URL')
    .transform(normalizePublicAssetInput)
    .optional()
    .nullable(),
});
export type UpdateMemberDto = z.infer<typeof updateMemberDto>;

export const offboardMemberDto = z.object({
  reassignToMemberId: z.string().uuid().optional().nullable(),
  reason: z.string().trim().max(500).optional(),
});
export type OffboardMemberDto = z.infer<typeof offboardMemberDto>;

export const updateMemberRoleDto = z
  .object({
    role: z.string().trim().min(2).max(50),
    validFrom: z.string().datetime().nullable().optional(),
    validTo: z.string().datetime().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const fromDate = data?.validFrom ? new Date(data.validFrom) : null;
    const toDate = data?.validTo ? new Date(data.validTo) : null;
    if (toDate && toDate.getTime() <= Date.now()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validTo'],
        message: 'Role expiration (validTo) must be in the future',
      });
    }
    if (fromDate && toDate && toDate.getTime() <= fromDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validTo'],
        message: 'Role expiration (validTo) must be after validFrom',
      });
    }
  });

export type UpdateMemberRoleDto = z.infer<typeof updateMemberRoleDto>;

export const updateMemberStatusDto = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

export type UpdateMemberStatusDto = z.infer<typeof updateMemberStatusDto>;

export const bulkInviteItemDto = z.object({
  email: z.string().trim().email(),
  role: z.string().trim().min(2).max(50).default('MEMBER'),
  roleId: z.string().uuid().optional(),
  firstName: z.string().trim().max(50).optional(),
  lastName: z.string().trim().max(50).optional(),
  phone: z.string().trim().max(30).optional(),
  memberCode: z.string().trim().max(50).optional(),
  jobTitle: z.string().trim().max(100).optional(),
  department: z.string().trim().max(100).optional(),
  primaryDepartmentId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  message: z.string().trim().max(1000).optional(),
});
export type BulkInviteItemDto = z.infer<typeof bulkInviteItemDto>;

export const bulkInviteMembersDto = z.object({
  invites: z
    .array(bulkInviteItemDto)
    .min(1, 'At least one invite is required')
    .max(50, 'Cannot invite more than 50 members in a single request'),
});

export type BulkInviteMembersDto = z.infer<typeof bulkInviteMembersDto>;

export const upsertTenantEmailConfigDto = z.object({
  host: z.string().trim().min(1, 'SMTP host is required'),
  port: z.coerce.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),
  user: z.string().trim().min(1, 'SMTP username is required'),
  password: z.string().min(1).optional(),
  fromEmail: z.string().trim().email('Valid from email address is required'),
  fromName: z.string().trim().max(100).optional(),
  replyTo: z.string().trim().email().optional(),
  isEnabled: z.boolean().default(true),
});

export type UpsertTenantEmailConfigDto = z.infer<typeof upsertTenantEmailConfigDto>;

export const testTenantEmailConfigDto = z.object({
  host: z.string().trim().optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  secure: z.boolean().optional(),
  user: z.string().trim().optional(),
  password: z.string().optional(),
  fromEmail: z.string().trim().email().optional(),
  fromName: z.string().trim().max(100).optional(),
  targetEmail: z.string().trim().email().optional(),
});

export type TestTenantEmailConfigDto = z.infer<typeof testTenantEmailConfigDto>;

export const resolvePublicTenantDto = z.object({
  slug: z.string().trim().optional(),
  domain: z.string().trim().optional(),
  host: z.string().trim().optional(),
});

export type ResolvePublicTenantDto = z.infer<typeof resolvePublicTenantDto>;

const hexColorRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const updateTenantBrandingDto = z.object({
  companyName: z.string().trim().max(100).optional().nullable(),
  logoUrl: z
    .string()
    .trim()
    .refine(isValidPublicAssetInput, 'Must be a valid storage path or URL')
    .transform(normalizePublicAssetInput)
    .optional()
    .or(z.literal(''))
    .nullable(),
  logoDarkUrl: z
    .string()
    .trim()
    .refine(isValidPublicAssetInput, 'Must be a valid storage path or URL')
    .transform(normalizePublicAssetInput)
    .optional()
    .or(z.literal(''))
    .nullable(),
  faviconUrl: z
    .string()
    .trim()
    .refine(isValidPublicAssetInput, 'Must be a valid storage path or URL')
    .transform(normalizePublicAssetInput)
    .optional()
    .or(z.literal(''))
    .nullable(),
  primaryColor: z.string().trim().regex(hexColorRegex, 'Invalid hex color code').optional(),
  accentColor: z.string().trim().regex(hexColorRegex, 'Invalid hex color code').optional(),
  secondaryColor: z
    .string()
    .trim()
    .regex(hexColorRegex, 'Invalid hex color code')
    .optional()
    .nullable()
    .or(z.literal('')),
  primaryDarkColor: z
    .string()
    .trim()
    .regex(hexColorRegex, 'Invalid hex color code')
    .optional()
    .nullable()
    .or(z.literal('')),
  accentDarkColor: z
    .string()
    .trim()
    .regex(hexColorRegex, 'Invalid hex color code')
    .optional()
    .nullable()
    .or(z.literal('')),
  secondaryDarkColor: z
    .string()
    .trim()
    .regex(hexColorRegex, 'Invalid hex color code')
    .optional()
    .nullable()
    .or(z.literal('')),
  fontFamily: z
    .enum(['Inter', 'Plus Jakarta Sans', 'Geist', 'Poppins', 'Outfit', 'Roboto'])
    .optional(),
  sidebarTheme: z.enum(['DARK', 'LIGHT', 'BRAND']).optional(),
  borderRadius: z
    .string()
    .trim()
    .max(20)
    .regex(/^(?:0|\d+(?:\.\d+)?(?:rem|px|em|%))$/, 'Use a non-negative CSS length or percentage')
    .optional()
    .nullable(),
  authHeadline: z.string().trim().max(150).optional().nullable().or(z.literal('')),
  authSubtitle: z.string().trim().max(300).optional().nullable().or(z.literal('')),
  authCoverUrl: z
    .string()
    .trim()
    .refine(isValidPublicAssetInput, 'Must be a valid storage path or URL')
    .transform(normalizePublicAssetInput)
    .optional()
    .or(z.literal(''))
    .nullable(),
  authLayout: z.enum(['SPLIT', 'CARD']).optional().nullable(),
  hideWatermark: z.boolean().optional().nullable(),
  customDomain: z
    .string()
    .trim()
    .max(255)
    .regex(/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, 'Must be a valid domain name')
    .optional()
    .nullable()
    .or(z.literal('')),
  supportEmail: z.string().trim().email().optional().nullable().or(z.literal('')),
});

export type UpdateTenantBrandingDto = z.infer<typeof updateTenantBrandingDto>;

export const updateTenantUrlSettingsDto = z.object({
  urlStyle: z.enum(['path', 'subdomain', 'customDomain']).optional(),
  customDomain: z
    .string()
    .trim()
    .max(255)
    .regex(/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, 'Must be a valid domain name')
    .optional()
    .nullable()
    .or(z.literal('')),
});

export type UpdateTenantUrlSettingsDto = z.infer<typeof updateTenantUrlSettingsDto>;

export const overrideTenantCustomDomainDto = z.object({
  customDomain: z
    .string()
    .trim()
    .max(255)
    .regex(/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, 'Must be a valid domain name')
    .optional(),
  status: z.enum(['PENDING', 'VERIFIED', 'FAILED']).default('VERIFIED'),
  reason: z.string().trim().max(300).optional(),
});

export type OverrideTenantCustomDomainDto = z.infer<typeof overrideTenantCustomDomainDto>;

export const ALLOWED_BRANDING_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/ico',
  'image/icon',
  'image/x-ico',
  'application/octet-stream',
  'application/x-ico',
] as const;

export const requestBrandingUploadUrlDto = z.object({
  type: z.enum(['logo', 'logo-dark', 'favicon', 'cover']),
  filename: z.string().trim().min(1),
  contentType: z
    .string()
    .trim()
    .refine(
      (val) =>
        (ALLOWED_BRANDING_MIME_TYPES as readonly string[]).includes(val) ||
        val.startsWith('image/'),
      {
        message:
          'Invalid content type. Must be a valid image format (PNG, JPEG, WebP, SVG, or ICO).',
      },
    ),
});

export type RequestBrandingUploadUrlDto = z.infer<typeof requestBrandingUploadUrlDto>;

export const searchAuditLogsDto = z.object({
  search: z.string().trim().optional(),
  action: z.string().trim().optional(),
  actions: z.array(z.string().trim()).optional(),
  entityType: z.string().trim().optional(),
  status: z.enum(['SUCCESS', 'WARNING', 'FAILED', 'ALL']).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type SearchAuditLogsDto = z.infer<typeof searchAuditLogsDto>;

export const acceptInviteDto = z.object({
  token: z.string().min(1),
  tenantId: z.string().uuid().optional(),
});

export type AcceptInviteDto = z.infer<typeof acceptInviteDto>;

export const transferOwnershipDto = z.object({
  newRoleForFormerOwner: z.string().trim().default('ADMIN'),
});

export type TransferOwnershipDto = z.infer<typeof transferOwnershipDto>;

export const verifyCustomDomainDto = z.object({
  bypassVerification: z.boolean().optional(),
});

export type VerifyCustomDomainDto = z.infer<typeof verifyCustomDomainDto>;

export const updateTenantSettingsDto = z.object({
  timezone: z.string().trim().min(1).max(100).optional(),
  locale: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .refine((val) => normalizeLocale(val) !== null, {
      message: 'Unsupported locale. Must be a supported language (e.g. en, hi, en-US, hi-IN)',
    })
    .optional(),
  currency: z.string().trim().length(3).optional(),
  dateFormat: z.string().trim().min(1).max(30).optional(),
  timeFormat: z.enum(['12h', '24h']).optional(),
  weekStartsOn: z.enum(['sunday', 'monday']).optional(),
  fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
  country: z.string().trim().min(2).max(100).optional(),
  industry: z.string().trim().max(100).optional().nullable(),
  companySize: z.string().trim().max(100).optional().nullable(),
  legalName: z.string().trim().max(200).optional().nullable(),
  taxId: z.string().trim().max(100).optional().nullable(),
  billingAddressId: z.string().uuid().optional().nullable(),
  supportEmail: z.string().trim().email().optional().nullable().or(z.literal('')),
  websiteUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  termsUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  privacyUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  defaultMemberRoleId: z.string().uuid().optional().nullable(),
  allowedEmailDomains: z.array(z.string().trim().min(1)).optional(),
  autoJoinDomains: z.boolean().optional(),
});

export type UpdateTenantSettingsDto = z.infer<typeof updateTenantSettingsDto>;

export const updateTenantSecurityPolicyDto = z.object({
  requireMfa: z.enum(['ALL', 'ADMINS', 'NONE']).optional(),
  passwordMinLength: z.number().int().min(8).max(128).optional(),
  passwordMaxAgeDays: z.number().int().min(1).max(365).optional().nullable(),
  sessionIdleMinutes: z.number().int().min(5).max(1440).optional(),
  sessionMaxHours: z.number().int().min(1).max(720).optional(),
  ipAllowlist: z.array(z.string().trim()).optional(),
  allowedAuthMethods: z.array(z.enum(['PASSWORD', 'MAGIC', 'SSO'])).optional(),
  enforceSso: z.boolean().optional(),
  allowSupportAccess: z.boolean().optional(),
  inviteExpiryDays: z.number().int().min(1).max(30).optional(),
  allowPersonalEmails: z.boolean().optional(),
});

export type UpdateTenantSecurityPolicyDto = z.infer<typeof updateTenantSecurityPolicyDto>;

const optionalTrimmedString = () =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().optional(),
  );

export const importMemberRowSchema = z.object({
  email: z.string().trim().min(1),
  role: z.string().trim().default('MEMBER'),
  firstName: optionalTrimmedString(),
  lastName: optionalTrimmedString(),
  jobTitle: optionalTrimmedString(),
  department: optionalTrimmedString(),
  phone: optionalTrimmedString(),
  managerEmail: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().optional().nullable(),
  ),
});

export const validateMemberImportDto = z.object({
  rows: z.array(importMemberRowSchema).min(1).max(500),
});

export type ValidateMemberImportDto = z.infer<typeof validateMemberImportDto>;

export const executeMemberImportDto = z.object({
  rows: z.array(importMemberRowSchema).min(1).max(500),
  sendInviteEmails: z.boolean().default(true),
});

export type ExecuteMemberImportDto = z.infer<typeof executeMemberImportDto>;

export const memberImportJobParamsDto = z.object({
  jobId: z.string().regex(/^[a-f0-9]{64}$/),
});
