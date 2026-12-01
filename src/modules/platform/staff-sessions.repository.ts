import { and, eq, gt, isNull } from 'drizzle-orm';

import { db } from '@/config/db';
import { platformStaff, staffSessions } from '@/db/schema';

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
