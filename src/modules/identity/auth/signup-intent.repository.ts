import { and, eq, gt } from 'drizzle-orm';

import { db } from '@/config/db';
import { signupIntents, type SignupIntent } from '@/db/schema';

/**
 * Upserts a short-lived signup plan hint for a newly registered user.
 */
export async function upsertSignupIntent(params: {
  userId: string;
  planKey: string;
  interval: 'monthly' | 'yearly';
  expiresAt: Date;
  couponCode?: string;
}): Promise<SignupIntent> {
  const [row] = await db
    .insert(signupIntents)
    .values({
      userId: params.userId,
      planKey: params.planKey,
      couponCode: params.couponCode ?? null,
      interval: params.interval,
      expiresAt: params.expiresAt,
    })
    .onConflictDoUpdate({
      target: signupIntents.userId,
      set: {
        planKey: params.planKey,
        couponCode: params.couponCode ?? null,
        interval: params.interval,
        expiresAt: params.expiresAt,
        updatedAt: new Date(),
      },
    })
    .returning();

  return row!;
}

/**
 * Finds a non-expired signup plan hint for a user.
 */
export async function findActiveSignupIntent(userId: string): Promise<SignupIntent | null> {
  const [row] = await db
    .select()
    .from(signupIntents)
    .where(and(eq(signupIntents.userId, userId), gt(signupIntents.expiresAt, new Date())))
    .limit(1);

  return row ?? null;
}

/**
 * Deletes any stored signup plan hint for a user.
 */
export async function deleteSignupIntent(userId: string): Promise<void> {
  await db.delete(signupIntents).where(eq(signupIntents.userId, userId));
}
