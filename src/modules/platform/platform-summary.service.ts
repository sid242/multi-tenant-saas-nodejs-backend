import { AppError } from '@/lib/errors';
import {
  hasPlatformReadPermission,
  platformReadScope,
  type PlatformReader,
} from '@/modules/access/pbac/context/platform-read-scope';

import { readPlatformSummary } from './platform-summary.repository';
import { PLATFORM_PERMISSIONS as p } from './platform.permissions';

export async function getPlatformSummary(staff: PlatformReader) {
  if (!hasPlatformReadPermission(staff, p.TENANTS_READ))
    throw AppError.forbidden('Workspace read permission required');
  const [tenants, staffScope, plans, support, audit, database] = await Promise.all([
    platformReadScope(staff, p.TENANTS_READ),
    platformReadScope(staff, p.STAFF_READ),
    platformReadScope(staff, p.BILLING_READ),
    platformReadScope(staff, p.SUPPORT_START),
    platformReadScope(staff, p.AUDIT_READ),
    platformReadScope(staff, p.DATABASE_OPERATE),
  ]);
  return readPlatformSummary(
    { tenants, staff: staffScope, plans, support, audit, database },
    {
      staff: hasPlatformReadPermission(staff, p.STAFF_READ),
      plans: hasPlatformReadPermission(staff, p.BILLING_READ),
      support: hasPlatformReadPermission(staff, p.SUPPORT_START),
      audit: hasPlatformReadPermission(staff, p.AUDIT_READ),
      database: hasPlatformReadPermission(staff, p.DATABASE_OPERATE),
    },
  );
}
