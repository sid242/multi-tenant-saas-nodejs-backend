import { randomUUID } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import jwt, { type JwtPayload } from 'jsonwebtoken';

import { db } from '@/config/db';
import { env } from '@/config/env';
import { redis } from '@/config/redis';
import { TOKEN_EXPIRATION } from '@/constants/index';
import { sessions, users } from '@/db/schema';
import { AppError } from '@/lib/errors';

import { createSessionRecord } from './sessions.repository';
import {
  createHashedVerificationToken,
  hashToken,
  verifyAndConsumeHashedToken,
} from './verification.repository';

export interface TokenUser {
  id: string;
  tokenVersion?: number | null;
}

export interface AccessTokenPayload extends JwtPayload {
  sub?: string;
  typ?: string;
  aud?: string | string[];
  authMethod?: string;
  ver?: number;
  sid?: string;
}

export interface SupportTokenPayload extends JwtPayload {
  typ: 'SUPPORT';
  sess: string;
  staffId: string;
  tenantId: string;
  mode: 'TENANT_SCOPED' | 'AS_MEMBER';
  scope: 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN';
  sub?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

/**
 * Verifies access token.
 * @param token - Input parameter.
 */
export const verifyAccessToken = (token: string): AccessTokenPayload =>
  jwt.verify(token, env.JWT_ACCESS_SECRET, {
    audience: 'customer-api',
    algorithms: ['HS256'],
  }) as AccessTokenPayload;

/**
 * Issues support token.
 * @param claims - Input parameter.
 * @param durationMinutes - Input parameter.
 */
export function issueSupportToken(
  claims: {
    sess: string;
    staffId: string;
    tenantId: string;
    mode: 'TENANT_SCOPED' | 'AS_MEMBER';
    scope: 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN';
    targetUserId?: string | null;
  },
  durationMinutes = 30,
): { token: string; expiresInSeconds: number } {
  const ttlSeconds = Math.max(60, Math.floor(durationMinutes * 60));
  const token = jwt.sign(
    {
      typ: 'SUPPORT',
      sess: claims.sess,
      staffId: claims.staffId,
      tenantId: claims.tenantId,
      mode: claims.mode,
      scope: claims.scope,
    },
    env.JWT_SUPPORT_SECRET,
    {
      subject: claims.targetUserId || claims.staffId,
      audience: 'customer-api',
      expiresIn: ttlSeconds,
    },
  );
  return { token, expiresInSeconds: ttlSeconds };
}

/**
 * Verifies support token.
 * @param token - Input parameter.
 */
export function verifySupportToken(token: string): SupportTokenPayload {
  const payload = jwt.verify(token, env.JWT_SUPPORT_SECRET, {
    audience: 'customer-api',
    algorithms: ['HS256'],
  }) as SupportTokenPayload;
  if (payload.typ !== 'SUPPORT' || !payload.sess || !payload.staffId || !payload.tenantId) {
    throw AppError.unauthorized('Invalid support token payload');
  }
  return payload;
}

/**
 * Issues impersonation token.
 * @param targetUser - Input parameter.
 * @param impersonator - Input parameter.
 * @param durationMinutes - Input parameter.
 * @param sessionId - Input parameter.
 */
export async function issueImpersonationToken(
  targetUser: TokenUser,
  impersonator: { id: string; type: 'USER' | 'STAFF'; role?: string },
  durationMinutes = 30,
  sessionId: string,
): Promise<{ accessToken: string; expiresInSeconds: number }> {
  const ttlSeconds = Math.max(60, Math.floor(durationMinutes * 60));
  const accessToken = jwt.sign(
    {
      typ: 'USER',
      impersonated: true,
      impersonatorId: impersonator.id,
      impersonatorType: impersonator.type,
      sessionId,
      ver: await currentUserTokenVersion(targetUser.id),
    },
    env.JWT_ACCESS_SECRET,
    {
      subject: targetUser.id,
      audience: 'customer-api',
      expiresIn: ttlSeconds,
    },
  );
  return { accessToken, expiresInSeconds: ttlSeconds };
}

const signAccessToken = (user: TokenUser, authMethod: string, sid: string): string =>
  jwt.sign({ typ: 'USER', authMethod, sid, ver: user.tokenVersion ?? 0 }, env.JWT_ACCESS_SECRET, {
    subject: user.id,
    audience: 'customer-api',
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });

/** Short-lived stateless access token + long-lived refresh token tracked in Redis (revocable). */
export async function issueTokens(
  user: TokenUser,
  authMethod = 'PASSWORD',
  expectedTokenVersion?: number,
): Promise<AuthTokens> {
  const currentVersion = await currentUserTokenVersion(user.id);
  if (expectedTokenVersion !== undefined && currentVersion !== expectedTokenVersion)
    throw AppError.unauthorized('Session revoked');
  // A concurrent revocation after this read still invalidates this version, including
  // when the session insert happens after the revoke-all session update.
  const tokenVersion = expectedTokenVersion ?? currentVersion;
  const jti = randomUUID();
  const refreshToken = jwt.sign({ authMethod, ver: tokenVersion }, env.JWT_REFRESH_SECRET, {
    subject: user.id,
    jwtid: jti,
    expiresIn: env.JWT_REFRESH_TTL_SECONDS,
  });
  await createSessionRecord({
    userId: user.id,
    refreshToken,
    expiresInSeconds: env.JWT_REFRESH_TTL_SECONDS,
  });
  return { accessToken: signAccessToken({ ...user, tokenVersion }, authMethod, jti), refreshToken };
}

/** One-time use: deleting the key makes replaying an old refresh token fail. */
export async function consumeRefreshToken(token: string): Promise<string> {
  const details = await consumeRefreshTokenDetails(token);
  return details.userId;
}

/**
 * Handles consume refresh token details.
 * @param token - Input parameter.
 */
export async function consumeRefreshTokenDetails(
  token: string,
): Promise<{ userId: string; authMethod: string; tokenVersion: number }> {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ['HS256'],
  }) as JwtPayload;
  if (!payload.sub || !payload.jti) throw AppError.unauthorized('Invalid refresh token');
  await assertAccessTokenActive(payload);
  const [consumed] = await db
    .update(sessions)
    .set({ isRevoked: true, revokedAt: new Date(), revokedReason: 'TOKEN_CONSUMED' })
    .where(
      and(
        eq(sessions.refreshTokenHash, hashToken(token)),
        eq(sessions.userId, payload.sub),
        eq(sessions.isRevoked, false),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .returning({ id: sessions.id });
  if (!consumed) throw AppError.unauthorized('Refresh token revoked or already used');
  return {
    userId: payload.sub,
    authMethod: typeof payload.authMethod === 'string' ? payload.authMethod : 'PASSWORD',
    tokenVersion: typeof payload.ver === 'number' ? payload.ver : 0,
  };
}

/**
 * Revokes refresh token.
 * @param token - Input parameter.
 * @param reason - Input parameter.
 */
export async function revokeRefreshToken(token: string, reason = 'USER_LOGOUT'): Promise<void> {
  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_REFRESH_SECRET, {
      algorithms: ['HS256'],
    }) as JwtPayload;
  } catch {
    return; // Invalid signatures cannot identify a session to revoke.
  }
  if (payload.sub && payload.jti)
    await db
      .update(sessions)
      .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
      .where(
        and(eq(sessions.userId, payload.sub), eq(sessions.refreshTokenHash, hashToken(token))),
      );
}

/** Revoke all active refresh tokens for a user (e.g. on password reset). */
export async function revokeAllUserTokens(
  userId: string,
  reason = 'ALL_TOKENS_REVOKED',
): Promise<void> {
  // Durable version is authoritative for both access and refresh tokens. No keyspace scan.
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ tokenVersion: sql`COALESCE(${users.tokenVersion}, 0) + 1` })
      .where(eq(users.id, userId));
    await tx
      .update(sessions)
      .set({ isRevoked: true, revokedAt: new Date(), revokedReason: reason })
      .where(eq(sessions.userId, userId));
  });
}

async function currentUserTokenVersion(userId: string): Promise<number> {
  const [user] = await db
    .select({ tokenVersion: users.tokenVersion })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw AppError.unauthorized('User account unavailable');
  return user.tokenVersion ?? 0;
}

/** Database state, rather than JWT expiry alone, decides whether a session is active. */
export async function assertAccessTokenActive(
  payload: AccessTokenPayload,
  options?: { legacyImpersonationCleanup?: boolean },
): Promise<void> {
  if (payload.impersonated && !options?.legacyImpersonationCleanup)
    throw AppError.unauthorized(
      'Global impersonation has been retired. Use approved workspace support.',
    );
  if (!payload.sub) throw AppError.unauthorized('Invalid token subject');
  const [user] = await db
    .select({ status: users.status, deletedAt: users.deletedAt, tokenVersion: users.tokenVersion })
    .from(users)
    .where(eq(users.id, payload.sub))
    .limit(1);
  if (
    !user ||
    user.deletedAt ||
    user.status !== 'ACTIVE' ||
    (payload.ver ?? 0) !== (user.tokenVersion ?? 0)
  )
    throw AppError.unauthorized('Session revoked or account inactive');
  if (payload.sid) {
    const [session] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.tokenId, payload.sid),
          eq(sessions.userId, payload.sub),
          eq(sessions.isRevoked, false),
          gt(sessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!session) throw AppError.unauthorized('Session revoked or expired');
  }
  if (payload.impersonated) {
    if (typeof payload.sessionId !== 'string')
      throw AppError.unauthorized('Invalid impersonation session');
    const raw = await redis.get(`auth:impersonation:${payload.sessionId}`);
    if (!raw) throw AppError.unauthorized('Impersonation session ended');
    const session: unknown = JSON.parse(raw);
    if (
      !session ||
      typeof session !== 'object' ||
      !('targetUserId' in session) ||
      session.targetUserId !== payload.sub ||
      !('impersonatorId' in session) ||
      session.impersonatorId !== payload.impersonatorId
    )
      throw AppError.unauthorized('Invalid impersonation session');
  }
}

/**
 * Creates password reset token.
 * @param userId - Input parameter.
 */
export async function createPasswordResetToken(userId: string): Promise<string> {
  const { rawToken } = await createHashedVerificationToken({
    userId,
    type: 'PASSWORD_RESET',
    ttlSeconds: TOKEN_EXPIRATION.PASSWORD_RESET_SECONDS,
  });
  return rawToken;
}

/**
 * Verifies and consume password reset token.
 * @param token - Input parameter.
 */
export async function verifyAndConsumePasswordResetToken(token: string): Promise<string> {
  const record = await verifyAndConsumeHashedToken(token, 'PASSWORD_RESET');
  return record.userId;
}

/**
 * Creates email verification token.
 * @param userId - Input parameter.
 */
export async function createEmailVerificationToken(userId: string): Promise<string> {
  const { rawToken } = await createHashedVerificationToken({
    userId,
    type: 'EMAIL_VERIFICATION',
    ttlSeconds: TOKEN_EXPIRATION.EMAIL_VERIFICATION_SECONDS,
  });
  return rawToken;
}

/**
 * Verifies and consume email verification token.
 * @param token - Input parameter.
 */
export async function verifyAndConsumeEmailVerificationToken(token: string): Promise<string> {
  const record = await verifyAndConsumeHashedToken(token, 'EMAIL_VERIFICATION');
  return record.userId;
}

export interface MagicLinkVerificationResult {
  userId: string;
  target?: string | null;
}

/**
 * Creates magic link token.
 * @param userId - Input parameter.
 * @param ttlSeconds - Input parameter.
 * @param target - Input parameter.
 */
export async function createMagicLinkToken(
  userId: string,
  ttlSeconds = 15 * 60,
  target?: string,
): Promise<string> {
  const { rawToken } = await createHashedVerificationToken({
    userId,
    type: 'MAGIC_LINK',
    target,
    ttlSeconds,
  });
  return rawToken;
}

/**
 * Verifies and consume magic link token.
 * @param token - Input parameter.
 */
export async function verifyAndConsumeMagicLinkToken(
  token: string,
): Promise<MagicLinkVerificationResult> {
  const record = await verifyAndConsumeHashedToken(token, 'MAGIC_LINK', {
    requireUntargeted: true,
  });
  return { userId: record.userId, target: record.target };
}

/**
 * Verifies and consume targeted invite token.
 * @param token - Input parameter.
 */
export async function verifyAndConsumeTargetedInviteToken(
  token: string,
): Promise<MagicLinkVerificationResult> {
  const record = await verifyAndConsumeHashedToken(token, 'MAGIC_LINK', {
    requireUntargeted: false,
  });
  return { userId: record.userId, target: record.target };
}
