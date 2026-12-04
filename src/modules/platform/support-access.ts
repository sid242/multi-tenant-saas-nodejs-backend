import { AppError } from '@/lib/errors';
import type { SupportTokenPayload } from '@/modules/auth/tokens';
import * as platformRepo from '@/modules/platform/platform.repository';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';

/**
 * Handles load active support access.
 * @param claims - Input parameter.
 */
export async function loadActiveSupportAccess(claims: SupportTokenPayload) {
  const session = await platformRepo.findSupportSessionById(claims.sess);
  if (!session || session.staffId !== claims.staffId || session.tenantId !== claims.tenantId) {
    throw AppError.unauthorized('Support session has ended');
  }
  if (session.status !== 'ACTIVE') {
    throw AppError.forbidden(`Support session is currently ${session.status.toLowerCase()}`);
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await platformRepo.terminateSupportSession(session.id, { status: 'EXPIRED' });
    throw AppError.unauthorized('Support session has expired');
  }

  const [staff, tenant, member] = await Promise.all([
    platformRepo.findStaffById(session.staffId),
    tenantsRepo.findTenantById(session.tenantId),
    session.mode === 'AS_MEMBER' && session.targetUserId
      ? tenantsRepo.findTenantMember(session.tenantId, session.targetUserId)
      : null,
  ]);

  const isStaffActive = staff?.status === 'ACTIVE';
  const isTenantAccessible =
    Boolean(tenant) &&
    !tenant?.deletedAt &&
    tenant?.allowSupportAccess !== false &&
    ['ACTIVE', 'TRIALING'].includes(tenant?.status ?? '');
  const isMemberValid =
    session.mode !== 'AS_MEMBER' ||
    (Boolean(member) && member?.id === session.targetMemberId && member?.status === 'ACTIVE');

  if (!isStaffActive || !isTenantAccessible || !isMemberValid || !tenant) {
    throw AppError.unauthorized('Support session no longer has workspace access');
  }

  return { session, tenant };
}
