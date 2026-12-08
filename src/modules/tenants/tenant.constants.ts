import { toEnum } from '@/lib/to-enum';

export const TENANT_STATUSES = ['ACTIVE', 'SUSPENDED', 'TRIALING', 'DEACTIVATED'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];
export const TENANT_STATUS = toEnum(TENANT_STATUSES);
