import { eq } from 'drizzle-orm';

import { db } from '@/config/db';
import { env } from '@/config/env';
import { users, type PublicUser } from '@/db/schema/index';
import { cache } from '@/lib/cache';
import { AppError } from '@/lib/errors';
import { createUploadPost, ensurePublicBucketPolicies } from '@/lib/s3';
import { safeFilename } from '@/lib/utils';
import { createMagicLinkToken, revokeAllUserTokens } from '@/modules/identity/sessions/tokens';
import * as loginEventsRepo from '@/modules/identity/sessions/user-login-events.repository';
import type {
  AvatarUploadUrlDto,
  ListLoginHistoryQueryDto,
  ListUsersQueryDto,
  UpdateMeDto,
} from '@/modules/identity/users/users.dto';
import * as userRepo from '@/modules/identity/users/users.repository';
import {
  createHashedVerificationToken,
  verifyAndConsumeHashedToken,
} from '@/modules/identity/verification/verification.repository';
import * as platformRepo from '@/modules/platform/platform.repository';
import {
  buildPlatformUrl,
  buildTenantUrl,
  getUserMembershipsWithCanonicalUrls,
} from '@/modules/tenants/tenant-url.service';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';
import { emailQueue } from '@/queues/index';

/**
 * Retrieves me.
 */
export const getMe = (id: string): Promise<PublicUser> =>
  cache.wrap(`user:${id}`, 300, async () => {
    const user = await userRepo.findById(id);
    if (user) return user;

    // Check if operator is a platform staff member in a support session
    const staff = await platformRepo.findStaffById(id);
    if (staff) {
      return {
        id: staff.id,
        firstName: staff.displayName,
        lastName: null,
        email: staff.email,
        emailVerifiedAt: staff.createdAt,
        role: 'ADMIN',
        status: staff.status,
        phoneNumber: null,
        phoneVerifiedAt: null,
        avatarUrl: null,
        twoFactorEnabledAt: staff.twoFactorEnabledAt,
        locale: 'en',
        timezone: 'UTC',
        dateFormat: 'YYYY-MM-DD',
        lastLoginAt: staff.lastLoginAt,
        createdAt: staff.createdAt,
        updatedAt: staff.updatedAt,
      } as PublicUser;
    }

    throw AppError.notFound('User not found');
  });

/**
 * Updates me.
 */
export async function updateMe(id: string, data: UpdateMeDto): Promise<PublicUser> {
  const updatePayload: Record<string, unknown> = {};
  if (data?.firstName !== undefined) updatePayload.firstName = data.firstName;
  if (data?.lastName !== undefined) updatePayload.lastName = data.lastName;

  if (data?.avatarUrl !== undefined) updatePayload.avatarUrl = data.avatarUrl;
  if (data?.locale !== undefined) updatePayload.locale = data.locale;
  if (data?.timezone !== undefined) updatePayload.timezone = data.timezone;
  if (data?.dateFormat !== undefined) updatePayload.dateFormat = data.dateFormat;

  if (data?.phoneNumber !== undefined) {
    updatePayload.phoneNumber = data.phoneNumber;
    updatePayload.phoneVerifiedAt = null;
  }
  const user = await userRepo.updateById(id, updatePayload);
  if (!user) throw AppError.notFound('User not found');
  await Promise.all([cache.del(`user:${id}`), cache.delByPrefix('users:list:')]);
  return user;
}

/**
 * Retrieves login history.
 */
export async function getLoginHistory(
  userId: string,
  query: ListLoginHistoryQueryDto,
): Promise<loginEventsRepo.PaginatedLoginHistoryResult> {
  return loginEventsRepo.findLoginHistoryByUserId(userId, {
    page: query?.page ?? 1,
    limit: query?.limit ?? 20,
  });
}

/** Lists users with pagination, optional search term, and status filter. */
export const listUsers = ({
  page,
  limit,
  search,
  q,
  status,
}: ListUsersQueryDto): Promise<userRepo.PaginatedUsersResult> => {
  const normalizedSearch = (search ?? q ?? '').trim();
  const normalizedStatus = status && status !== 'ALL' ? status : undefined;
  const cacheKey = `users:list:${page}:${limit}:${normalizedStatus ?? 'ALL'}:${encodeURIComponent(normalizedSearch)}`;

  return cache.wrap(cacheKey, 30, async () => {
    return userRepo.findPaginated({
      page,
      limit,
      search: normalizedSearch || undefined,
      status: normalizedStatus,
    });
  });
};

/**
 * Retrieves user by id.
 */
export async function getUserById(id: string): Promise<PublicUser> {
  const user = await userRepo.findById(id);
  if (!user) throw AppError.notFound('User not found');
  return user;
}

/**
 * Updates user status.
 */
export async function updateUserStatus(
  targetUserId: string,
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED',
): Promise<PublicUser> {
  const updated = await userRepo.updateStatus(targetUserId, status);
  if (!updated) throw AppError.notFound('User not found');

  // If account is suspended or deactivated, immediately terminate active refresh sessions
  const revocationPromise =
    status === 'SUSPENDED' || status === 'DEACTIVATED'
      ? revokeAllUserTokens(targetUserId, `ACCOUNT_${status}`)
      : Promise.resolve();

  await Promise.all([
    cache.del(`user:${targetUserId}`),
    cache.delByPrefix('users:list:'),
    revocationPromise,
  ]);
  return updated;
}

/**
 * Builds s3 public url.
 */
export function buildS3PublicUrl(key: string): string {
  if (env.S3_ENDPOINT) {
    const base = env.S3_ENDPOINT.replace(/\/$/, '');
    return `${base}/${env.S3_BUCKET}/${key}`;
  }
  return `https://${env.S3_BUCKET}.s3.${env.AWS_REGION}.amazonaws.com/${key}`;
}

/**
 * Retrieves avatar upload url.
 */
export async function getAvatarUploadUrl(userId: string, dto: AvatarUploadUrlDto) {
  const user = await userRepo.findById(userId);
  if (!user) throw AppError.notFound('User not found');

  await ensurePublicBucketPolicies();

  const sanitized = safeFilename(dto.filename || 'avatar.png');
  const key = `avatars/${userId}/${Date.now()}-${sanitized}`;

  const upload = await createUploadPost({
    key,
    contentType: dto.contentType,
    expiresIn: 300,
  });

  return {
    upload,
    fileKey: key,
    publicUrl: key,
  };
}

/**
 * Retrieves memberships.
 */
export async function getMemberships(userId: string) {
  return getUserMembershipsWithCanonicalUrls(userId);
}

/**
 * Requests email change.
 */
export async function requestEmailChange(userId: string, newEmail: string) {
  const normalizedNewEmail = newEmail.toLowerCase().trim();
  const user = await userRepo.findById(userId);
  if (!user) throw AppError.notFound('User not found');

  if (user.email.toLowerCase() === normalizedNewEmail) {
    throw AppError.badRequest('New email address must be different from current email');
  }

  const existing = await userRepo.findByEmail(normalizedNewEmail);
  if (existing) {
    throw AppError.conflict('An account with this email address already exists');
  }

  await db
    .update(users)
    .set({ pendingEmail: normalizedNewEmail, updatedAt: new Date() })
    .where(eq(users.id, userId));

  const { rawToken } = await createHashedVerificationToken({
    userId,
    type: 'EMAIL_CHANGE',
    target: normalizedNewEmail,
    ttlSeconds: 24 * 3600,
  });

  const exposeDev = Boolean(env.EXPOSE_DEV_TOKENS) && process.env.NODE_ENV !== 'production';

  // Queue email to new address
  await emailQueue.add(
    'verify-email',
    {
      to: normalizedNewEmail,
      name: [user.firstName, user.lastName].filter(Boolean).join(' ') || 'User',
      token: rawToken,
    },
    { jobId: `email-change-${userId}-${Date.now()}` },
  );

  await cache.del(`user:${userId}`);

  return {
    success: true,
    message: `Verification link sent to ${normalizedNewEmail}. Please confirm to complete email change.`,
    token: exposeDev ? rawToken : undefined,
  };
}

/**
 * Handles confirm email change.
 */
export async function confirmEmailChange(userId: string, token: string) {
  const record = await verifyAndConsumeHashedToken(token, 'EMAIL_CHANGE');
  if (record.userId !== userId) {
    throw AppError.forbidden('Verification token belongs to another account');
  }

  const newEmail = record.target;
  if (!newEmail) {
    throw AppError.badRequest('No pending email address bound to this verification token');
  }

  const existing = await userRepo.findByEmail(newEmail);
  if (existing && existing.id !== userId) {
    throw AppError.conflict('An account with this email address already exists');
  }

  await db
    .update(users)
    .set({
      email: newEmail,
      pendingEmail: null,
      emailVerifiedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));

  // Revoke all other active sessions for security after sensitive email change
  await revokeAllUserTokens(userId, 'EMAIL_CHANGED');
  await Promise.all([cache.del(`user:${userId}`), cache.delByPrefix('users:list:')]);

  const updatedUser = await userRepo.findById(userId);
  return {
    success: true,
    message: 'Email address updated successfully',
    user: updatedUser,
  };
}

/**
 * Generates a single-use magic activation link for an individual user so platform operators
 * can share it directly if automated email delivery failed.
 */
export async function generateUserActivationMagicLink(
  actorStaffId: string,
  targetUserId: string,
  sendEmail = false,
  requestId?: string,
) {
  const user = await userRepo.findById(targetUserId);
  if (!user) throw AppError.notFound('User not found');
  if (user.status === 'SUSPENDED' || user.status === 'DEACTIVATED') {
    throw AppError.badRequest(
      `Cannot generate activation link for a ${user.status.toLowerCase()} account`,
    );
  }

  const rawToken = await createMagicLinkToken(user.id);
  const userTenants = await tenantsRepo.findUserTenants(user.id);
  const magicLinkUrl =
    userTenants.length === 1 && userTenants[0]?.id
      ? await buildTenantUrl(userTenants[0].id, `/magic-link?token=${rawToken}`)
      : buildPlatformUrl(`/magic-link?token=${rawToken}`);

  if (sendEmail) {
    await emailQueue
      .add(
        'magic-link',
        {
          to: user.email,
          name: user.firstName,
          token: rawToken,
          magicLinkUrl,
        },
        { jobId: `admin-magic-link-${user.id}-${Date.now()}` },
      )
      .catch(() => {});
  }

  await platformRepo.logPlatformAction({
    actorStaffId,
    action: 'user.activation_link_generated',
    targetType: 'user',
    targetId: user.id,
    metadata: {
      email: user.email,
      sendEmail,
    },
    requestId,
  });

  return {
    userId: user.id,
    email: user.email,
    magicLinkUrl,
    expiresInMinutes: 15,
    emailQueued: sendEmail,
  };
}
