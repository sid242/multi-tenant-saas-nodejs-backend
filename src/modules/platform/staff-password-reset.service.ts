import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { Secret, TOTP } from 'otpauth';

import { db } from '@/config/db';
import { platformStaff, staffPasswordResets, staffSessions } from '@/db/schema';
import { decrypt } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { passwordHasher as bcrypt } from '@/lib/password-hasher';
import { consumeTotpCode } from '@/modules/auth/totp-replay';
import { buildPlatformUrl } from '@/modules/tenants/tenant-url.service';
import { emailQueue } from '@/queues';

import { assertPlatformPermissionsGrantable, assertPlatformRoleGrantable } from './platform-grants';
import type { CompleteStaffPasswordResetDto, ResetStaffPasswordDto } from './platform.dto';
import * as platformRepo from './platform.repository';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function requestStaffPasswordReset(
  actorStaffId: string,
  staffId: string,
  input: ResetStaffPasswordDto,
  requestId?: string,
) {
  if (actorStaffId === staffId) throw AppError.forbidden('Use your own account password settings');
  const staff = await platformRepo.findStaffById(staffId);
  const actor = await platformRepo.findStaffById(actorStaffId);
  if (!staff || !actor || actor.status !== 'ACTIVE')
    throw AppError.notFound('Active staff account not found');
  await assertPlatformRoleGrantable(actorStaffId, staff.roleId);
  await assertPlatformPermissionsGrantable(
    actorStaffId,
    await platformRepo.getEffectiveStaffPermissionKeys(staff.id, staff.roleId),
  );
  const actorPermissions = await platformRepo.getEffectiveStaffPermissionKeys(
    actor.id,
    actor.roleId,
  );
  if (
    actor.roleKey !== 'SUPER_ADMIN' &&
    !actorPermissions.includes('*') &&
    !actorPermissions.includes('platform_staff:update')
  )
    throw AppError.forbidden('Staff update permission required');
  const credentials = await platformRepo.findStaffByEmail(actor.email);
  if (!credentials?.twoFactorEnabledAt || !credentials.twoFactorSecret)
    throw AppError.forbidden(
      'Enroll in two-factor authentication before resetting staff credentials',
    );
  const totp = new TOTP({
    secret: Secret.fromBase32(decrypt(credentials.twoFactorSecret)),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  });
  const delta = await consumeTotpCode(totp, input.code, 'staff', actorStaffId);
  if (delta === null)
    throw AppError.badRequest('Invalid or already used authenticator code. Enter a fresh code.');
  const token = randomBytes(32).toString('hex');
  await db.transaction(async (tx) => {
    await tx
      .update(staffPasswordResets)
      .set({ consumedAt: new Date() })
      .where(and(eq(staffPasswordResets.staffId, staffId), isNull(staffPasswordResets.consumedAt)));
    await tx.insert(staffPasswordResets).values({
      staffId,
      requestedByStaffId: actorStaffId,
      reason: input.reason,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + 15 * 60_000),
    });
    await tx
      .update(platformStaff)
      .set({ passwordResetRequiredAt: new Date() })
      .where(eq(platformStaff.id, staffId));
    await tx
      .update(staffSessions)
      .set({ revokedAt: new Date() })
      .where(eq(staffSessions.staffId, staffId));
  });
  await platformRepo.logPlatformAction({
    actorStaffId,
    action: 'platform_staff.password_reset_requested',
    targetType: 'staff',
    targetId: staffId,
    requestId,
    metadata: { reason: input.reason },
  });
  const resetUrl = new URL(buildPlatformUrl('/platform/reset-password'));
  resetUrl.hash = new URLSearchParams({ token }).toString();
  await emailQueue.add(
    'password-reset',
    { to: staff.email, name: staff.displayName, token, resetUrl: resetUrl.toString() },
    { jobId: `staff-password-reset-${hash(token)}` },
  );
  return {
    message:
      'A single-use reset link was sent to the staff member. Existing sessions have been revoked.',
  };
}

export async function completeStaffPasswordReset(
  input: CompleteStaffPasswordResetDto,
  requestId?: string,
) {
  const passwordHash = await bcrypt.hash(input.password, 12);
  const staffId = await db.transaction(async (tx) => {
    const [record] = await tx
      .update(staffPasswordResets)
      .set({ consumedAt: new Date() })
      .where(
        and(
          eq(staffPasswordResets.tokenHash, hash(input.token)),
          isNull(staffPasswordResets.consumedAt),
          gt(staffPasswordResets.expiresAt, new Date()),
        ),
      )
      .returning({ staffId: staffPasswordResets.staffId });
    if (!record) throw AppError.badRequest('Reset link is invalid, expired or already used');
    const [staff] = await tx
      .update(platformStaff)
      .set({ passwordHash, passwordResetRequiredAt: null })
      .where(and(eq(platformStaff.id, record.staffId), eq(platformStaff.status, 'ACTIVE')))
      .returning({ id: platformStaff.id });
    if (!staff) throw AppError.forbidden('Staff account is inactive');
    await tx
      .update(staffSessions)
      .set({ revokedAt: new Date() })
      .where(eq(staffSessions.staffId, staff.id));
    return staff.id;
  });
  await platformRepo.logPlatformAction({
    actorStaffId: staffId,
    action: 'platform_staff.password_reset_completed',
    targetType: 'staff',
    targetId: staffId,
    requestId,
  });
  return { message: 'Password updated. Sign in with your new password and two-factor code.' };
}
