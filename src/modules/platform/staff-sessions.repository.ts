import { and, eq, gt, isNull } from 'drizzle-orm';

import { db } from '@/config/db';
import { platformStaff, staffSessions } from '@/db/schema';

/**
 * Persist a staff session for later revocation and authentication checks.
 * @param staffId Staff account owning the session.
 * @param expiresAt Absolute session expiry.
 * @param ipAddress Optional originating client IP for auditing.
 * @param userAgent Optional originating browser identifier.
 * @returns The persisted session ID to include in the staff token.
 * @throws If the database write fails or returns no session.
 */
export async function createStaffSession(
  staffId: string,
  expiresAt: Date,
  ipAddress?: string,
  userAgent?: string,
): Promise<string> {
  const [session] = await db
    .insert(staffSessions)
    .values({ staffId, expiresAt, ipAddress, userAgent })
    .returning({ id: staffSessions.id });
  if (!session) throw new Error('Staff session creation failed');
  return session.id;
}

/**
 * Check that a session belongs to active staff, is unrevoked and unexpired, and has no required reset.
 * @param staffId Expected staff account ID.
 * @param sessionId Persisted session ID from the staff token.
 * @returns True only when every session and staff-state check succeeds.
 * @throws If the database cannot verify the session.
 */
export async function isStaffSessionActive(staffId: string, sessionId: string): Promise<boolean> {
  const [session] = await db
    .select({ id: staffSessions.id })
    .from(staffSessions)
    .innerJoin(platformStaff, eq(staffSessions.staffId, platformStaff.id))
    .where(
      and(
        eq(staffSessions.id, sessionId),
        eq(staffSessions.staffId, staffId),
        isNull(staffSessions.revokedAt),
        isNull(platformStaff.passwordResetRequiredAt),
        eq(platformStaff.status, 'ACTIVE'),
        gt(staffSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return Boolean(session);
}

/**
 * Revoke one staff session or every unrevoked session for the staff account.
 * @param staffId Staff account whose sessions should be revoked.
 * @param sessionId Specific session ID; omit to revoke all sessions for this staff account.
 * @returns Resolves after persisting revocations, including when no sessions match.
 * @throws If the database update fails.
 */
export async function revokeStaffSessions(staffId: string, sessionId?: string): Promise<void> {
  await db
    .update(staffSessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(staffSessions.staffId, staffId),
        sessionId ? eq(staffSessions.id, sessionId) : undefined,
        isNull(staffSessions.revokedAt),
      ),
    );
}
