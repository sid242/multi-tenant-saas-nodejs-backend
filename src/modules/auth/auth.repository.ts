import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import { publicUser, users, type PublicUser, type User } from '@/db/schema/index';

export interface CreateUserData {
  email: string;
  passwordHash?: string | null;
  firstName: string;
  lastName: string;
}

/** Creates user. */
export async function createUser({
  email,
  passwordHash,
  firstName,
  lastName,
}: CreateUserData): Promise<PublicUser> {
  const [user] = await db
    .insert(users)
    .values({
      email: email.toLowerCase(),
      passwordHash,
      firstName,
      lastName: lastName ?? '',
    })
    .returning(publicUser);
  return user as PublicUser;
}

/**
 * Finds by email.
 * @param email - Input parameter.
 */
export async function findByEmail(email: string): Promise<User | null> {
  const [record] = await db
    .select()
    .from(users)
    .where(eq(users.email, email.toLowerCase()))
    .limit(1);
  return record ?? null;
}

/**
 * Finds public user by id.
 * @param id - Input parameter.
 */
export async function findPublicUserById(id: string): Promise<PublicUser | null> {
  const [user] = await db.select(publicUser).from(users).where(eq(users.id, id)).limit(1);
  return (user as PublicUser) ?? null;
}

/**
 * Finds by id.
 * @param id - Input parameter.
 */
export async function findById(id: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return user ?? null;
}

/**
 * Updates password.
 * @param id - Input parameter.
 * @param passwordHash - Input parameter.
 */
export async function updatePassword(id: string, passwordHash: string): Promise<PublicUser | null> {
  const [user] = await db
    .update(users)
    .set({
      passwordHash,
      passwordChangedAt: new Date(),
      tokenVersion: sql`COALESCE(${users.tokenVersion}, 0) + 1`,
    })
    .where(eq(users.id, id))
    .returning(publicUser);
  return (user as PublicUser) ?? null;
}

/**
 * Handles consume recovery code.
 * @param userId - Input parameter.
 * @param expectedCodes - Input parameter.
 * @param usedIndex - Input parameter.
 */
export async function consumeRecoveryCode(
  userId: string,
  expectedCodes: string[],
  usedIndex: number,
): Promise<boolean> {
  const [updated] = await db
    .update(users)
    .set({ twoFactorRecoveryCodes: expectedCodes.filter((_, index) => index !== usedIndex) })
    .where(
      and(
        eq(users.id, userId),
        sql`${users.twoFactorRecoveryCodes}::jsonb = ${JSON.stringify(expectedCodes)}::jsonb`,
      ),
    )
    .returning({ id: users.id });
  return Boolean(updated);
}

/**
 * Handles mark email verified.
 * @param id - Input parameter.
 */
export async function markEmailVerified(id: string): Promise<PublicUser | null> {
  const [user] = await db
    .update(users)
    .set({ emailVerifiedAt: new Date(), status: 'ACTIVE' })
    .where(eq(users.id, id))
    .returning(publicUser);
  return (user as PublicUser) ?? null;
}

/**
 * Enables two factor.
 * @param id - Input parameter.
 * @param encryptedSecret - Input parameter.
 * @param hashedRecoveryCodes - Input parameter.
 */
export async function enableTwoFactor(
  id: string,
  encryptedSecret: string,
  hashedRecoveryCodes: string[],
): Promise<void> {
  await db
    .update(users)
    .set({
      twoFactorSecret: encryptedSecret,
      twoFactorEnabledAt: new Date(),
      twoFactorRecoveryCodes: hashedRecoveryCodes,
    })
    .where(eq(users.id, id));
}

/**
 * Disables two factor.
 * @param id - Input parameter.
 */
export async function disableTwoFactor(id: string): Promise<void> {
  await db
    .update(users)
    .set({
      twoFactorSecret: null,
      twoFactorEnabledAt: null,
      twoFactorRecoveryCodes: null,
    })
    .where(eq(users.id, id));
}

/**
 * Updates recovery codes.
 * @param id - Input parameter.
 * @param hashedCodes - Input parameter.
 */
export async function updateRecoveryCodes(id: string, hashedCodes: string[]): Promise<void> {
  await db.update(users).set({ twoFactorRecoveryCodes: hashedCodes }).where(eq(users.id, id));
}

/**
 * Updates login success.
 * @param id - Input parameter.
 */
export async function updateLoginSuccess(id: string): Promise<void> {
  await db
    .update(users)
    .set({
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      lastSeenAt: new Date(),
    })
    .where(eq(users.id, id));
}

/**
 * Records failed login.
 * @param id - Input parameter.
 */
export async function recordFailedLogin(
  id: string,
): Promise<{ failedLoginAttempts: number; lockedUntil: Date | null }> {
  const [updated] = await db
    .update(users)
    .set({
      failedLoginAttempts: sql`COALESCE(${users.failedLoginAttempts}, 0) + 1`,
      lastSeenAt: new Date(),
    })
    .where(eq(users.id, id))
    .returning({ failedLoginAttempts: users.failedLoginAttempts });

  const attempts = updated?.failedLoginAttempts ?? 1;
  let lockedUntil: Date | null = null;
  if (attempts >= 5) {
    const lockMins = 15 * Math.pow(2, Math.min(attempts - 5, 4));
    lockedUntil = new Date(Date.now() + lockMins * 60 * 1000);
    await db.update(users).set({ lockedUntil }).where(eq(users.id, id));
  }

  return { failedLoginAttempts: attempts, lockedUntil };
}
