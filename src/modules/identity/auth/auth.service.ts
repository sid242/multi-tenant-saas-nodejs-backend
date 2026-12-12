import crypto from 'node:crypto';

import { env } from '@/config/env';
import { redis } from '@/config/redis';
import { AUTH_MESSAGES, REDIS_PREFIXES } from '@/constants/index';
import type { PublicUser, User } from '@/db/schema';
import { cache } from '@/lib/cache';
import { AppError } from '@/lib/errors';
import { passwordHasher as bcrypt } from '@/lib/password-hasher';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import { billingRepo } from '@/modules/billing/billing.repository';
import type {
  ChangePasswordDto,
  CreateHandoffDto,
  ForgotPasswordDto,
  LoginDto,
  RedeemHandoffDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from '@/modules/identity/auth/auth.dto';
import * as authRepo from '@/modules/identity/auth/auth.repository';
import * as signupIntentRepo from '@/modules/identity/auth/signup-intent.repository';
import {
  createTwoFactorChallenge,
  type TwoFactorChallengeData,
} from '@/modules/identity/mfa/two-factor.service';
import * as sessionsRepo from '@/modules/identity/sessions/sessions.repository';
import {
  consumeRefreshTokenDetails,
  createEmailVerificationToken,
  createMagicLinkToken,
  createPasswordResetToken,
  issueTokens,
  revokeAllUserTokens,
  verifyAndConsumeEmailVerificationToken,
  verifyAndConsumeMagicLinkToken,
  verifyAndConsumePasswordResetToken,
  type AuthTokens,
} from '@/modules/identity/sessions/tokens';
import * as loginEventsRepo from '@/modules/identity/sessions/user-login-events.repository';
import { assertSsoNotEnforced } from '@/modules/identity/sso/sso.enforcement';
import { hashToken } from '@/modules/identity/verification/verification.repository';
import {
  buildPlatformUrl,
  buildTenantUrl,
  getUserMembershipsWithCanonicalUrls,
  type UserMembershipSummary,
} from '@/modules/tenants/tenant-url.service';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';
import { emailQueue } from '@/queues/index';

// Compared against when the user doesn't exist, so response time doesn't reveal valid emails.
const DUMMY_HASH = '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';

export { getUserMembershipsWithCanonicalUrls, type UserMembershipSummary };

export interface ClientContext {
  ip?: string;
  userAgent?: string;
  country?: string;
  city?: string;
  deviceName?: string;
  deviceType?: string;
}

export interface AuthResult extends AuthTokens {
  user: PublicUser;
  memberships: UserMembershipSummary[];
}

export interface RegisterResult {
  user: PublicUser;
  emailVerificationRequired: true;
  message: string;
}

/** Registers the target value. */
export async function register(
  { email, password, firstName, lastName, planKey, billingInterval, couponCode }: RegisterDto,
  _clientContext?: ClientContext,
): Promise<RegisterResult> {
  const passwordHash = await bcrypt.hash(password, 12);

  const user = await authRepo.createUser({
    email,
    passwordHash,
    firstName: firstName.trim(),
    lastName: lastName.trim(),
  });
  await cache.delByPrefix(REDIS_PREFIXES.USERS_LIST_CACHE);

  if (planKey) {
    try {
      const plan = await billingRepo.findPlanByKey(planKey.toUpperCase());
      if (plan && plan.isPublic && plan.isActive) {
        await signupIntentRepo.upsertSignupIntent({
          userId: user.id,
          planKey: plan.key,
          couponCode,
          interval: billingInterval === 'yearly' ? 'yearly' : 'monthly',
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        });
      }
    } catch {
      /* treat signup plan hint as best-effort only */
    }
  }

  // Slow/unreliable work goes to the queue, not the request path. jobId makes it idempotent.
  const verificationToken = await createEmailVerificationToken(user.id);
  const verifyUrl = buildPlatformUrl(
    `/verify-email?token=${encodeURIComponent(verificationToken)}`,
  );
  await Promise.all([
    emailQueue.add(
      'welcome',
      { to: user.email, name: user.firstName },
      { jobId: `welcome-${user.id}` },
    ),
    emailQueue.add(
      'verify-email',
      { to: user.email, name: user.firstName, token: verificationToken, verifyUrl },
      { jobId: `verify-email-${user.id}-${Date.now()}` },
    ),
  ]);

  return {
    user,
    emailVerificationRequired: true,
    message: 'Registration successful. Please check your email to verify your account.',
  };
}

/**
 * Handles login.
 */
export async function login(
  { email, password }: LoginDto,
  clientContext?: ClientContext,
): Promise<AuthResult | TwoFactorChallengeData> {
  const record = await authRepo.findByEmail(email);

  // Timing parity: always compare with dummy hash if email does not exist
  if (!record) {
    await bcrypt.compare(password, DUMMY_HASH);
    await loginEventsRepo.recordLoginEvent({
      userId: null,
      result: 'FAILED',
      method: 'PASSWORD',
      ip: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      country: clientContext?.country,
      city: clientContext?.city,
    });
    throw AppError.unauthorized(AUTH_MESSAGES.INVALID_CREDENTIALS);
  }

  // If user account is managed without password (e.g. SCIM/SSO provisioned)
  if (!record.passwordHash) {
    await assertSsoNotEnforced({ email: record.email, userId: record.id });
    await loginEventsRepo.recordLoginEvent({
      userId: record.id,
      result: 'FAILED',
      method: 'PASSWORD',
      ip: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      country: clientContext?.country,
      city: clientContext?.city,
    });
    throw AppError.unauthorized(AUTH_MESSAGES.INVALID_CREDENTIALS);
  }

  // Account Lockout check with timing parity
  if (record.lockedUntil && new Date(record.lockedUntil).getTime() > Date.now()) {
    await bcrypt.compare(password, DUMMY_HASH);
    await loginEventsRepo.recordLoginEvent({
      userId: record.id,
      result: 'LOCKED',
      method: 'PASSWORD',
      ip: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      country: clientContext?.country,
      city: clientContext?.city,
    });
    throw AppError.unauthorized(AUTH_MESSAGES.INVALID_CREDENTIALS);
  }

  const ok = await bcrypt.compare(password, record.passwordHash);
  if (!ok || record.deletedAt) {
    const { lockedUntil } = await authRepo.recordFailedLogin(record.id);
    await loginEventsRepo.recordLoginEvent({
      userId: record.id,
      result: lockedUntil ? 'LOCKED' : 'FAILED',
      method: 'PASSWORD',
      ip: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      country: clientContext?.country,
      city: clientContext?.city,
    });

    throw AppError.unauthorized(AUTH_MESSAGES.INVALID_CREDENTIALS);
  }

  if (record.status === 'SUSPENDED' || record.status === 'DEACTIVATED') {
    throw AppError.forbidden(`Account is ${record.status.toLowerCase()}`);
  }

  // Mandatory SSO enforcement check (allows break-glass for OWNER accounts with ssoBypass: true)
  await assertSsoNotEnforced({ email: record.email, userId: record.id });

  if (!record.emailVerifiedAt) {
    throw AppError.forbidden(AUTH_MESSAGES.EMAIL_NOT_VERIFIED, {
      email: record.email,
      emailVerified: false,
    });
  }

  // Reset lockout counters upon successful authentication
  await authRepo.updateLoginSuccess(record.id);

  // If 2FA is enabled, return a challenge instead of tokens
  if (record.twoFactorEnabledAt) {
    return createTwoFactorChallenge(record.id);
  }

  await loginEventsRepo.recordLoginEvent({
    userId: record.id,
    result: 'SUCCESS',
    method: 'PASSWORD',
    ip: clientContext?.ip,
    userAgent: clientContext?.userAgent,
    country: clientContext?.country,
    city: clientContext?.city,
  });

  const user: PublicUser = {
    id: record.id,
    email: record.email,
    firstName: record.firstName,
    lastName: record.lastName,
    status: record.status,
    emailVerifiedAt: record.emailVerifiedAt,
    phoneNumber: record.phoneNumber,
    phoneVerifiedAt: record.phoneVerifiedAt,
    twoFactorEnabledAt: record.twoFactorEnabledAt,
    locale: record.locale,
    timezone: record.timezone,
    dateFormat: record.dateFormat,
    lastLoginAt: new Date(),
    createdAt: record.createdAt,
  };

  const tokens = await issueTokens(user);
  if (tokens.refreshToken) {
    await sessionsRepo.createSessionRecord({
      userId: user.id,
      refreshToken: tokens.refreshToken,
      userAgent: clientContext?.userAgent,
      ipAddress: clientContext?.ip,
      deviceName: clientContext?.deviceName,
      country: clientContext?.country,
      city: clientContext?.city,
      expiresInSeconds: 30 * 24 * 3600,
    });
  }

  const memberships = await getUserMembershipsWithCanonicalUrls(record.id);
  return { user, ...tokens, memberships };
}

/**
 * Handles refresh.
 */
export async function refresh(
  refreshToken: string,
  clientContext?: ClientContext,
): Promise<AuthTokens & { memberships: UserMembershipSummary[] }> {
  const refreshTokenHash = hashToken(refreshToken);
  const existingSession = await sessionsRepo.findSessionByRefreshTokenHash(refreshTokenHash);

  // Refresh token rotation reuse detection (H6)
  if (existingSession && (existingSession.isRevoked || existingSession.rotatedAt)) {
    const isRotatedOrConsumed =
      Boolean(existingSession.rotatedAt) || existingSession.revokedReason === 'TOKEN_CONSUMED';
    if (!isRotatedOrConsumed) {
      // Explicitly logged out or administratively revoked session: reject without nuking other devices
      throw AppError.unauthorized('Session has been revoked');
    }

    const rotatedAtMs = new Date(
      existingSession.rotatedAt ?? existingSession.revokedAt ?? 0,
    ).getTime();
    if (Date.now() - rotatedAtMs < 10_000) {
      // Concurrent refresh within 10s grace window: reject without revoking active family
      throw AppError.unauthorized('Refresh token already rotated');
    }

    // Reuse of an already rotated token outside grace window: revoke entire family
    if (existingSession.familyId) {
      await sessionsRepo.revokeSessionFamily(existingSession.familyId, 'TOKEN_REUSE_DETECTED');
    }
    await revokeAllUserTokens(existingSession.userId, 'TOKEN_REUSE_DETECTED');
    throw AppError.unauthorized('Refresh token reuse detected. All sessions have been revoked.');
  }

  const { userId, authMethod, tokenVersion } = await consumeRefreshTokenDetails(refreshToken);
  const user = await authRepo.findPublicUserById(userId);
  if (!user) throw AppError.unauthorized();
  if (!user.emailVerifiedAt) {
    throw AppError.forbidden(AUTH_MESSAGES.EMAIL_NOT_VERIFIED, {
      email: user.email,
      emailVerified: false,
    });
  }

  const tokens = await issueTokens(user, authMethod, tokenVersion);
  const newSession = await sessionsRepo.createSessionRecord({
    userId: user.id,
    refreshToken: tokens.refreshToken,
    familyId: existingSession?.familyId ?? undefined,
    userAgent: clientContext?.userAgent ?? existingSession?.userAgent ?? undefined,
    ipAddress: clientContext?.ip ?? existingSession?.ipAddress ?? undefined,
    deviceName: clientContext?.deviceName ?? existingSession?.deviceName ?? undefined,
    country: clientContext?.country ?? existingSession?.country ?? undefined,
    city: clientContext?.city ?? existingSession?.city ?? undefined,
    expiresInSeconds: 30 * 24 * 3600,
  });

  if (existingSession) {
    await sessionsRepo.markSessionRotated(existingSession.id, newSession.id);
  }

  const memberships = await getUserMembershipsWithCanonicalUrls(user.id);
  return { ...tokens, memberships };
}

/**
 * Revokes other sessions.
 */
export async function revokeOtherSessions(
  userId: string,
  currentSessionId?: string,
): Promise<{ count: number; message: string }> {
  const count = await sessionsRepo.revokeOtherUserSessions(userId, currentSessionId);
  return {
    count,
    message:
      count > 0
        ? `${count} other session(s) revoked successfully.`
        : 'No other active sessions found.',
  };
}

/** Handles forgot password. */
export async function forgotPassword({ email }: ForgotPasswordDto): Promise<{ message: string }> {
  const record = await authRepo.findByEmail(email);

  if (record) {
    const token = await createPasswordResetToken(record.id);
    const resetUrl = buildPlatformUrl(`/reset-password?token=${encodeURIComponent(token)}`);
    await emailQueue.add(
      'password-reset',
      { to: record.email, name: record.firstName, token, resetUrl },
      { jobId: `pwd-reset-${record.id}-${Date.now()}` },
    );
  }

  return { message: AUTH_MESSAGES.PASSWORD_RESET_SENT };
}

/** Resets password. */
export async function resetPassword({
  token,
  password,
}: ResetPasswordDto): Promise<{ message: string }> {
  const userId = await verifyAndConsumePasswordResetToken(token);
  const existingUser = await authRepo.findById(userId);
  if (existingUser) {
    await assertSsoNotEnforced({ email: existingUser.email, userId: existingUser.id });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await authRepo.updatePassword(userId, passwordHash);
  if (!user) throw AppError.notFound('User not found');

  await Promise.all([
    revokeAllUserTokens(userId, 'PASSWORD_RESET'),
    cache.del(`${REDIS_PREFIXES.USER_CACHE}${userId}`),
  ]);

  return { message: AUTH_MESSAGES.PASSWORD_RESET_SUCCESS };
}

/**
 * Handles change password.
 */
export async function changePassword(
  userId: string,
  { currentPassword, newPassword }: ChangePasswordDto,
): Promise<{ message: string }> {
  const user = await authRepo.findById(userId);
  if (!user || user.deletedAt) {
    throw AppError.notFound('User not found');
  }

  if (!user.passwordHash) {
    throw AppError.badRequest('Password changes are not permitted for SSO-managed accounts');
  }

  const isCurrentValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isCurrentValid) {
    throw AppError.badRequest(AUTH_MESSAGES.CURRENT_PASSWORD_INCORRECT);
  }

  const isSame = await bcrypt.compare(newPassword, user.passwordHash);
  if (isSame) {
    throw AppError.badRequest(AUTH_MESSAGES.NEW_PASSWORD_SAME);
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await authRepo.updatePassword(userId, passwordHash);

  await cache.del(`${REDIS_PREFIXES.USER_CACHE}${userId}`);

  return { message: AUTH_MESSAGES.PASSWORD_CHANGED_SUCCESS };
}

/**
 * Requests email verification.
 */
export async function requestEmailVerification(identifier: {
  userId?: string;
  email?: string;
}): Promise<{ message: string }> {
  let user: User | null = null;
  if (identifier.userId) {
    user = await authRepo.findById(identifier.userId);
  } else if (identifier.email) {
    user = await authRepo.findByEmail(identifier.email);
  }

  // Prevent email enumeration: return generic message if user not found
  if (!user) {
    return { message: AUTH_MESSAGES.VERIFICATION_EMAIL_SENT };
  }

  if (user.emailVerifiedAt) {
    if (identifier.userId) {
      throw AppError.badRequest(AUTH_MESSAGES.EMAIL_ALREADY_VERIFIED);
    }
    return { message: AUTH_MESSAGES.VERIFICATION_EMAIL_SENT };
  }

  const token = await createEmailVerificationToken(user.id);
  const verifyUrl = buildPlatformUrl(`/verify-email?token=${encodeURIComponent(token)}`);
  await emailQueue.add(
    'verify-email',
    { to: user.email, name: user.firstName, token, verifyUrl },
    { jobId: `verify-email-${user.id}-${Date.now()}` },
  );

  return { message: AUTH_MESSAGES.VERIFICATION_EMAIL_SENT };
}

/** Verifies email. */
export async function verifyEmail({
  token,
}: VerifyEmailDto): Promise<{ user: PublicUser; message: string }> {
  const userId = await verifyAndConsumeEmailVerificationToken(token);
  const user = await authRepo.markEmailVerified(userId);

  if (!user) throw AppError.notFound('User not found');
  await cache.del(`${REDIS_PREFIXES.USER_CACHE}${userId}`);

  return { user, message: AUTH_MESSAGES.EMAIL_VERIFIED_SUCCESS };
}

export interface MagicLinkRequestResult {
  message: string;
  email: string;
  expiresInMinutes: number;
  token?: string;
  magicLinkUrl?: string;
}

/**
 * Requests magic link.
 */
export async function requestMagicLink(email: string): Promise<MagicLinkRequestResult> {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await authRepo.findByEmail(normalizedEmail);

  if (user) {
    await assertSsoNotEnforced({ email: normalizedEmail, userId: user.id });
  } else {
    await assertSsoNotEnforced({ email: normalizedEmail });
  }

  const genericMessage =
    'If an account exists with this email, a magic sign-in link has been sent.';

  if (!user || user.deletedAt || user.status === 'SUSPENDED' || user.status === 'DEACTIVATED') {
    return {
      message: genericMessage,
      email: normalizedEmail,
      expiresInMinutes: 15,
    };
  }

  const rawToken = await createMagicLinkToken(user.id);
  const userTenants = await tenantsRepo.findUserTenants(user.id);
  let magicLinkUrl: string;
  if (userTenants.length === 1 && userTenants[0]?.id) {
    magicLinkUrl = await buildTenantUrl(userTenants[0].id, `/magic-link?token=${rawToken}`);
  } else {
    magicLinkUrl = buildPlatformUrl(`/magic-link?token=${rawToken}`);
  }

  await emailQueue.add(
    'magic-link',
    {
      to: user.email,
      name: user.firstName,
      token: rawToken,
      magicLinkUrl,
    },
    { jobId: `magic-link-${user.id}-${Date.now()}` },
  );

  const exposeDev = Boolean(env.EXPOSE_DEV_TOKENS) && process.env.NODE_ENV !== 'production';

  return {
    message: genericMessage,
    email: user.email,
    expiresInMinutes: 15,
    token: exposeDev ? rawToken : undefined,
    magicLinkUrl: exposeDev ? magicLinkUrl : undefined,
  };
}

/**
 * Verifies magic link.
 */
export async function verifyMagicLink(token: string): Promise<AuthResult | TwoFactorChallengeData> {
  const { userId } = await verifyAndConsumeMagicLinkToken(token);
  const userRecord = await authRepo.findById(userId);
  if (!userRecord || userRecord.deletedAt) {
    throw AppError.unauthorized('User account not found');
  }

  // Mandatory SSO enforcement check
  await assertSsoNotEnforced({ email: userRecord.email, userId: userRecord.id });

  if (userRecord.status === 'SUSPENDED' || userRecord.status === 'DEACTIVATED') {
    throw AppError.forbidden(`Account is ${userRecord.status.toLowerCase()}`);
  }

  let finalUser: PublicUser | null = null;
  // If user was PENDING_VERIFICATION or unverified, mark as ACTIVE and emailVerifiedAt
  if (!userRecord.emailVerifiedAt || userRecord.status === 'PENDING_VERIFICATION') {
    finalUser = await authRepo.markEmailVerified(userRecord.id);
  }

  if (!finalUser) {
    finalUser = await authRepo.findPublicUserById(userRecord.id);
  }

  if (!finalUser) {
    throw AppError.internal('Failed to retrieve user status');
  }

  await cache.del(`${REDIS_PREFIXES.USER_CACHE}${userId}`);

  // Enforce 2FA challenge if enabled on the account (H1)
  if (userRecord.twoFactorEnabledAt) {
    return createTwoFactorChallenge(userRecord.id);
  }

  const memberships = await getUserMembershipsWithCanonicalUrls(finalUser.id);
  return { user: finalUser, ...(await issueTokens(finalUser, 'MAGIC_LINK')), memberships };
}

interface AtomicGetDelClient {
  getdel?: (key: string) => Promise<string | null>;
  eval?: (script: string, numkeys: number, ...args: string[]) => Promise<unknown>;
}

/**
 * Atomically retrieves and deletes a key from Redis, supporting both native GETDEL and Lua fallback.
 */
async function atomicGetDel(redisClient: AtomicGetDelClient, key: string): Promise<string | null> {
  if (typeof redisClient?.getdel === 'function') {
    try {
      return (await redisClient.getdel(key)) ?? null;
    } catch {
      /* fallback to Lua */
    }
  }
  return (await redisClient?.eval?.(
    "local v = redis.call('get', KEYS[1]); if v then redis.call('del', KEYS[1]); end; return v;",
    1,
    key,
  )) as string | null;
}

/**
 * Creates handoff.
 */
export async function createHandoff(
  userId: string,
  { tenantId, targetHost }: CreateHandoffDto,
  authMethod = 'PASSWORD',
): Promise<{ handoffUrl: string; code: string }> {
  const [member, tenant] = await Promise.all([
    tenantsRepo.findTenantMember(tenantId, userId),
    tenantsRepo.findTenantById(tenantId),
  ]);
  if (
    member?.status !== 'ACTIVE' ||
    !tenant ||
    tenant.deletedAt ||
    !['ACTIVE', 'TRIALING'].includes(tenant.status)
  ) {
    throw AppError.forbidden('You are not an active member of this workspace');
  }

  const normalizedTargetHost = targetHost.trim().toLowerCase();
  const target = [new URL(await buildTenantUrl(tenantId, '')), new URL(buildPlatformUrl('/'))].find(
    (url) => url.host.toLowerCase() === normalizedTargetHost,
  );
  if (!target) {
    throw AppError.badRequest('Target host must match the tenant canonical host or platform host');
  }

  const code = crypto.randomBytes(32).toString('hex');
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  await redis?.set?.(
    `handoff:${codeHash}`,
    JSON.stringify({ userId, tenantId, targetHost: normalizedTargetHost, authMethod }),
    'EX',
    60,
  );

  await logSecurityEvent({
    userId,
    tenantId,
    action: 'AUTH_HANDOFF_ISSUED',
    entityType: 'handoff',
    entityId: codeHash,
    metadata: { targetHost: normalizedTargetHost, authMethod },
  });

  const handoffUrl = new URL('/api/auth/handoff', target.origin);
  handoffUrl.searchParams.set('code', code);
  return { handoffUrl: handoffUrl.toString(), code };
}

/** Handles redeem handoff. */
export async function redeemHandoff({
  code,
  host,
}: RedeemHandoffDto): Promise<AuthResult & { tenantId: string }> {
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  const key = `handoff:${codeHash}`;

  const raw = await atomicGetDel(redis, key);
  if (!raw) {
    throw AppError.unauthorized('Handoff code is invalid or has expired', {
      code: 'HANDOFF_EXPIRED',
    });
  }

  const payload = JSON.parse(raw) as {
    userId?: string;
    tenantId?: string;
    targetHost?: string;
    authMethod?: string;
  };
  const normalizedHost = host.trim().toLowerCase();

  if (!payload?.targetHost || payload.targetHost !== normalizedHost) {
    throw AppError.unauthorized('Handoff target host mismatch', { code: 'HANDOFF_HOST_MISMATCH' });
  }

  if (!payload?.userId || !payload?.tenantId) {
    throw AppError.unauthorized('Invalid handoff payload');
  }

  const [userRecord, member, tenant] = await Promise.all([
    authRepo.findById(payload.userId),
    tenantsRepo.findTenantMember(payload.tenantId, payload.userId),
    tenantsRepo.findTenantById(payload.tenantId),
  ]);
  if (
    member?.status !== 'ACTIVE' ||
    !tenant ||
    tenant.deletedAt ||
    !['ACTIVE', 'TRIALING'].includes(tenant.status)
  ) {
    throw AppError.forbidden('Workspace access is no longer active');
  }
  if (!userRecord || userRecord?.deletedAt) {
    throw AppError.unauthorized('User not found');
  }

  if (userRecord?.status === 'SUSPENDED' || userRecord?.status === 'DEACTIVATED') {
    throw AppError.forbidden(`Account is ${userRecord.status.toLowerCase()}`);
  }

  const user: PublicUser = {
    id: userRecord.id,
    email: userRecord.email,
    firstName: userRecord.firstName,
    lastName: userRecord.lastName,
    status: userRecord.status,
    emailVerifiedAt: userRecord.emailVerifiedAt,
    phoneNumber: userRecord.phoneNumber,
    phoneVerifiedAt: userRecord.phoneVerifiedAt,
    twoFactorEnabledAt: userRecord.twoFactorEnabledAt,
    locale: userRecord.locale,
    timezone: userRecord.timezone,
    dateFormat: userRecord.dateFormat,
    lastLoginAt: userRecord.lastLoginAt,
    createdAt: userRecord.createdAt,
  };

  const tokens = await issueTokens(user, payload.authMethod ?? 'SSO');
  const memberships = await getUserMembershipsWithCanonicalUrls(user.id);

  await logSecurityEvent({
    userId: user.id,
    tenantId: payload.tenantId,
    action: 'AUTH_HANDOFF_REDEEMED',
    entityType: 'handoff',
    entityId: codeHash,
    metadata: { host: normalizedHost },
  });

  return {
    user,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    memberships,
    tenantId: payload.tenantId,
  };
}

/** Handles impersonate user. */
export async function impersonateUser(_input: {
  caller: { id: string; type: 'USER' | 'STAFF'; email?: string };
  targetUserId: string;
  reason: string;
  durationMinutes?: number;
}): Promise<{
  accessToken: string;
  sessionId: string;
  expiresInSeconds: number;
  expiresInMinutes: number;
  targetUser: { id: string; firstName: string; lastName?: string | null; email: string };
}> {
  throw AppError.forbidden(
    'Global impersonation is disabled. Use workspace-scoped support with verified approval.',
  );
}

/** Stops impersonation. */
export async function stopImpersonation({
  sessionId,
  impersonatorId,
  targetUserId,
}: {
  sessionId?: string;
  impersonatorId?: string;
  targetUserId?: string;
}): Promise<{ message: string }> {
  if (sessionId) {
    await redis.del(`auth:impersonation:${sessionId}`);
  }

  if (targetUserId) {
    await logSecurityEvent({
      userId: targetUserId,
      action: 'IMPERSONATION_STOPPED',
      entityType: 'user',
      entityId: targetUserId,
      metadata: {
        sessionId,
        impersonatorId,
      },
    });
  }

  return { message: 'Impersonation session stopped successfully' };
}
