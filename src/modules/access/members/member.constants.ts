import { toEnum } from '@/lib/to-enum';

export const MEMBER_STATUSES = ['ACTIVE', 'INVITED', 'SUSPENDED'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export const MEMBER_STATUS = toEnum(MEMBER_STATUSES);
