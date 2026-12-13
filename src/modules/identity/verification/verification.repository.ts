import crypto from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import { redis } from '@/config/redis';
import { REDIS_PREFIXES } from '@/constants/index';
import { verificationTokens, type VerificationToken } from '@/db/schema/index';
import { AppError } from '@/lib/errors';

/**
 * Handles hash token.
 */
export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/** Read-only identity resolution for limiter buckets; verification still consumes attempts atomically. */
export async function resolveTwoFactorChallengeIdentity(
  rawToken: unknown,
): Promise<string | undefined> {
  if (typeof rawToken !== 'string' || rawToken.length > 256) return undefined;
  const [record] = await db
    .select({ userId: verificationTokens.userId })
    .from(verificationTokens)
    .where(
      and(
        eq(verificationTokens.tokenHash, hashToken(rawToken)),
        eq(verificationTokens.type, 'TWO_FACTOR_CHALLENGE'),
        isNull(verificationTokens.usedAt),
        gt(verificationTokens.expiresAt, new Date()),
        lt(verificationTokens.attempts, verificationTokens.maxAttempts),
      ),
    )
    .limit(1);
  return record?.userId ? `user:${record.userId}` : undefined;
}

export interface CreateTokenParams {
  userId: string;
  type:
    | 'EMAIL_VERIFICATION'
    | 'PASSWORD_RESET'
    | 'EMAIL_CHANGE'
    | 'PHONE_OTP'
    | 'MAGIC_LINK'
    | 'TWO_FACTOR_CHALLENGE';
  target?: string;
  ttlSeconds: number;
}

/** Creates hashed verification token. */
export async function createHashedVerificationToken({
  userId,
  type,
  target,
  ttlSeconds,
}: CreateTokenParams): Promise<{ rawToken: string; tokenRecord: VerificationToken }> {
  const rawToken = crypto.randomUUID();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  const [tokenRecord] = await db
    .insert(verificationTokens)
    .values({
      userId,
      tokenHash,
      type,
      target,
      attempts: 0,
      maxAttempts: 5,
      expiresAt,
    })
    .returning();

  if (!tokenRecord) {
    throw AppError.internal('Failed to persist verification token');
  }

  // Cache in Redis for ultra-fast lookup with TTL
  const cacheKey = `${REDIS_PREFIXES.EMAIL_VERIFICATION}hash:${tokenHash}`;
  await redis.set(cacheKey, JSON.stringify({ userId, type, id: tokenRecord.id }), 'EX', ttlSeconds);

  return { rawToken, tokenRecord };
}

/**
 * Verifies and consume hashed token.
 */
export async function verifyAndConsumeHashedToken(
  rawToken: string,
  type:
    | 'EMAIL_VERIFICATION'
    | 'PASSWORD_RESET'
    | 'EMAIL_CHANGE'
    | 'PHONE_OTP'
    | 'MAGIC_LINK'
    | 'TWO_FACTOR_CHALLENGE',
  options?: { requireUntargeted?: boolean },
): Promise<VerificationToken> {
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const [tokenRecord] = await db
    .select()
    .from(verificationTokens)
    .where(and(eq(verificationTokens.tokenHash, tokenHash), eq(verificationTokens.type, type)))
    .limit(1);

  if (!tokenRecord) {
    throw AppError.badRequest('Verification token is invalid or has expired');
  }

  if (options?.requireUntargeted && tokenRecord.target) {
    throw AppError.badRequest('Verification token cannot be used for this flow');
  }

  if (tokenRecord.usedAt) {
    throw AppError.badRequest('Verification token has already been used');
  }

  if (tokenRecord.attempts >= tokenRecord.maxAttempts) {
    throw AppError.badRequest(
      'Maximum verification attempts exceeded. Please request a new token.',
    );
  }

  if (tokenRecord.expiresAt < now) {
    throw AppError.badRequest('Verification token has expired');
  }

  // Atomically mark token as used (prevents parallel replay races)
  const [updated] = await db
    .update(verificationTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(verificationTokens.id, tokenRecord.id),
        isNull(verificationTokens.usedAt),
        lt(verificationTokens.attempts, verificationTokens.maxAttempts),
        gt(verificationTokens.expiresAt, now),
      ),
    )
    .returning();

  if (!updated) {
    throw AppError.badRequest('Verification token is invalid, expired, or already used');
  }

  // Remove from Redis cache
  const cacheKey = `${REDIS_PREFIXES.EMAIL_VERIFICATION}hash:${tokenHash}`;
  await redis.del(cacheKey);

  return updated;
}

/**
 * Atomically increments attempt count on a challenge token without consuming it yet.
 * Rejects once maxAttempts is reached or token is expired/used.
 */
export async function incrementVerificationAttempt(
  rawToken: string,
  type: 'TWO_FACTOR_CHALLENGE',
): Promise<VerificationToken> {
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const [updated] = await db
    .update(verificationTokens)
    .set({ attempts: sql`${verificationTokens.attempts} + 1` })
    .where(
      and(
        eq(verificationTokens.tokenHash, tokenHash),
        eq(verificationTokens.type, type),
        isNull(verificationTokens.usedAt),
        lt(verificationTokens.attempts, verificationTokens.maxAttempts),
        gt(verificationTokens.expiresAt, now),
      ),
    )
    .returning();

  if (!updated) {
    throw AppError.badRequest(
      'Verification challenge is invalid, expired, or exceeded max attempts',
    );
  }

  return updated;
}

/**
 * Handles consume verification token by id.
 */
export async function consumeVerificationTokenById(id: string): Promise<void> {
  const [updated] = await db
    .update(verificationTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(verificationTokens.id, id), isNull(verificationTokens.usedAt)))
    .returning({ id: verificationTokens.id });

  if (!updated) {
    throw AppError.badRequest('Verification token has already been used');
  }
}
