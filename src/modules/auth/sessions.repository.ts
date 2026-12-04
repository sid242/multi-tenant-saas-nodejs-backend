import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, ne } from 'drizzle-orm';
import jwt from 'jsonwebtoken';

import { db } from '@/config/db';
import { sessions, type SessionRecord } from '@/db/schema/index';

import { hashToken } from './verification.repository';

export interface CreateSessionParams {
  userId: string;
  refreshToken: string;
  familyId?: string;
  userAgent?: string;
  ipAddress?: string;
  deviceType?: string;
  deviceName?: string;
  country?: string;
  city?: string;
  expiresInSeconds: number;
}

/** Creates session record. */
export async function createSessionRecord({
  userId,
  refreshToken,
  familyId,
  userAgent,
  ipAddress,
  deviceType,
  deviceName,
  country,
  city,
  expiresInSeconds,
}: CreateSessionParams): Promise<SessionRecord> {
  const refreshTokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
  const assignedFamilyId = familyId ?? randomUUID();
  const decoded = jwt.decode(refreshToken);
  const tokenId =
    decoded && typeof decoded === 'object' && typeof decoded.jti === 'string'
      ? decoded.jti
      : undefined;

  const [session] = await db
    .insert(sessions)
    .values({
      userId,
      refreshTokenHash,
      tokenId,
      familyId: assignedFamilyId,
      userAgent,
      ipAddress,
      deviceType,
      deviceName,
      country,
      city,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: sessions.refreshTokenHash,
      set: {
        lastActiveAt: new Date(),
        userAgent,
        ipAddress,
        deviceType,
        deviceName,
        country,
        city,
        ...(familyId ? { familyId } : {}),
      },
    })
    .returning();

  return session!;
}

/**
 * Finds session by refresh token hash.
 * @param refreshTokenHash - Input parameter.
 */
export async function findSessionByRefreshTokenHash(
  refreshTokenHash: string,
): Promise<SessionRecord | null> {
  const [record] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.refreshTokenHash, refreshTokenHash))
    .limit(1);

  return record ?? null;
}

/**
 * Finds session by id.
 * @param sessionId - Input parameter.
 */
export async function findSessionById(sessionId: string): Promise<SessionRecord | null> {
  const [record] = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);

  return record ?? null;
}

/**
 * Finds user active sessions.
 * @param userId - Input parameter.
 */
export async function findUserActiveSessions(userId: string): Promise<SessionRecord[]> {
  return db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        eq(sessions.isRevoked, false),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(sessions.lastActiveAt));
}

/**
 * Revokes session by id.
 * @param sessionId - Input parameter.
 * @param userId - Input parameter.
 * @param reason - Input parameter.
 */
export async function revokeSessionById(
  sessionId: string,
  userId: string,
  reason = 'USER_REVOKED',
): Promise<boolean> {
  const [updated] = await db
    .update(sessions)
    .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .returning();

  return !!updated;
}

/**
 * Revokes session family.
 * @param familyId - Input parameter.
 * @param reason - Input parameter.
 */
export async function revokeSessionFamily(
  familyId: string,
  reason = 'TOKEN_REUSE_DETECTED',
): Promise<void> {
  await db
    .update(sessions)
    .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
    .where(eq(sessions.familyId, familyId));
}

/**
 * Revokes other user sessions.
 * @param userId - Input parameter.
 * @param keepSessionId - Input parameter.
 * @param reason - Input parameter.
 */
export async function revokeOtherUserSessions(
  userId: string,
  keepSessionId?: string,
  reason = 'REVOKED_OTHER_SESSIONS',
): Promise<number> {
  const condition = keepSessionId
    ? and(
        eq(sessions.userId, userId),
        eq(sessions.isRevoked, false),
        ne(sessions.id, keepSessionId),
      )
    : and(eq(sessions.userId, userId), eq(sessions.isRevoked, false));

  const updated = await db
    .update(sessions)
    .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
    .where(condition)
    .returning();

  return updated.length;
}

/**
 * Revokes all user sessions.
 * @param userId - Input parameter.
 * @param reason - Input parameter.
 */
export async function revokeAllUserSessions(
  userId: string,
  reason = 'ALL_SESSIONS_REVOKED',
): Promise<void> {
  await db
    .update(sessions)
    .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
    .where(eq(sessions.userId, userId));
}

/**
 * Handles mark session rotated.
 * @param sessionId - Input parameter.
 * @param replacedBySessionId - Input parameter.
 */
export async function markSessionRotated(
  sessionId: string,
  replacedBySessionId: string,
): Promise<void> {
  const now = new Date();
  await db
    .update(sessions)
    .set({
      isRevoked: true,
      revokedAt: now,
      revokedReason: 'TOKEN_ROTATED',
      rotatedAt: now,
      replacedBy: replacedBySessionId,
      replacedBySessionId,
    })
    .where(eq(sessions.id, sessionId));
}

/**
 * Handles touch session active.
 * @param sessionId - Input parameter.
 */
export async function touchSessionActive(sessionId: string): Promise<void> {
  await db.update(sessions).set({ lastActiveAt: new Date() }).where(eq(sessions.id, sessionId));
}
