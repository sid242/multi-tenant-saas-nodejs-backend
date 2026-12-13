import { Router, type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';

import { env } from '@/config/env';
import { ACCESS_TOKEN_COOKIE, AUTH_HEADERS, PLATFORM_STAFF_TOKEN_COOKIE } from '@/constants/index';
import { AppError } from '@/lib/errors';
import { requirePlatformAuth } from '@/middleware/platform';
import {
  authLimiter,
  authSecurityLimiter,
  customerMfaLimiter,
  handoffRedeemLimiter,
  loginIpLimiter,
  sessionLimiter,
  socketTicketLimiter,
} from '@/middleware/rate-limit';
import { blockInSupportSession } from '@/middleware/support';
import { validate } from '@/middleware/validate';
import { optionalAuth, requireAuth } from '@/modules/access/guards/auth';
import * as controller from '@/modules/identity/auth/auth.controller';
import {
  changePasswordDto,
  createHandoffDto,
  disableTwoFactorDto,
  enableTwoFactorDto,
  forgotPasswordDto,
  impersonateUserDto,
  loginDto,
  redeemHandoffDto,
  refreshTokenDto,
  regenerateRecoveryCodesDto,
  registerDto,
  requestEmailVerificationDto,
  requestMagicLinkDto,
  resetPasswordDto,
  revokeOtherSessionsDto,
  revokeSessionParamsDto,
  verifyEmailDto,
  verifyMagicLinkDto,
  verifyTwoFactorChallengeDto,
} from '@/modules/identity/auth/auth.dto';
import { createSocketTicket } from '@/modules/identity/sessions/socket-ticket.controller';
import { socketTicketDto } from '@/modules/identity/sessions/socket-tickets';
import { verifyAccessToken } from '@/modules/identity/sessions/tokens';

const router = Router();
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
router.post(
  '/socket-ticket',
  socketTicketLimiter,
  validate({ body: socketTicketDto }),
  createSocketTicket,
);

async function requireCallerAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  let token: string | undefined;
  const header = req.headers.authorization;
  if (header?.startsWith(AUTH_HEADERS.PREFIX)) {
    token = header.slice(AUTH_HEADERS.PREFIX.length).trim();
  } else if (req.cookies?.[PLATFORM_STAFF_TOKEN_COOKIE]) {
    token = req.cookies[PLATFORM_STAFF_TOKEN_COOKIE];
  } else if (req.cookies?.[ACCESS_TOKEN_COOKIE]) {
    token = req.cookies[ACCESS_TOKEN_COOKIE];
  }

  if (!token) return next(AppError.unauthorized('Authentication required'));

  try {
    const decoded = jwt.verify(token, env.JWT_PLATFORM_SECRET, {
      audience: 'platform-api',
      algorithms: ['HS256'],
    }) as { typ?: string } | string;
    if (typeof decoded === 'object' && decoded?.typ === 'STAFF') {
      return requirePlatformAuth(req, _res, next);
    }
  } catch {
    // Continue to user access token check
  }

  try {
    const payload = verifyAccessToken(token);
    if (payload?.typ === 'USER') {
      return requireAuth(req, _res, next);
    }
  } catch {
    // Both checks failed
  }

  return next(AppError.unauthorized('Invalid or expired authentication credentials'));
}

router.post('/register', authLimiter, validate({ body: registerDto }), controller.register);
router.post('/login', loginIpLimiter, authLimiter, validate({ body: loginDto }), controller.login);
router.post(
  '/magic-link/request',
  authLimiter,
  validate({ body: requestMagicLinkDto }),
  controller.requestMagicLink,
);
router.post(
  '/magic-link/verify',
  authLimiter,
  validate({ body: verifyMagicLinkDto }),
  controller.verifyMagicLink,
);
router.post('/refresh', sessionLimiter, validate({ body: refreshTokenDto }), controller.refresh);
router.post('/logout', sessionLimiter, validate({ body: refreshTokenDto }), controller.logout);
router.post(
  '/forgot-password',
  authLimiter,
  validate({ body: forgotPasswordDto }),
  controller.forgotPassword,
);
router.post(
  '/reset-password',
  authLimiter,
  validate({ body: resetPasswordDto }),
  controller.resetPassword,
);
router.post(
  '/change-password',
  sessionLimiter,
  requireAuth,
  blockInSupportSession('Change Password'),
  validate({ body: changePasswordDto }),
  controller.changePassword,
);
router.post(
  '/verify-email/request',
  authLimiter,
  optionalAuth,
  validate({ body: requestEmailVerificationDto }),
  controller.requestEmailVerification,
);
router.post(
  '/verify-email/confirm',
  authLimiter,
  validate({ body: verifyEmailDto }),
  controller.verifyEmail,
);

// --- Active Device Sessions Management ---
router.get(
  '/sessions',
  sessionLimiter,
  requireAuth,
  blockInSupportSession('List Sessions'),
  controller.listSessions,
);
router.post(
  '/sessions/revoke-others',
  sessionLimiter,
  requireAuth,
  blockInSupportSession('Revoke Other Sessions'),
  validate({ body: revokeOtherSessionsDto }),
  controller.revokeOtherSessions,
);
router.delete(
  '/sessions/:sessionId',
  sessionLimiter,
  requireAuth,
  blockInSupportSession('Revoke Session'),
  validate({ params: revokeSessionParamsDto }),
  controller.revokeSession,
);

// --- Two-Factor Authentication ---
router.post(
  '/2fa/setup',
  requireAuth,
  sessionLimiter,
  blockInSupportSession('2FA Setup'),
  controller.setupTwoFactor,
);
router.post(
  '/2fa/enable',
  requireAuth,
  sessionLimiter,
  blockInSupportSession('2FA Enable'),
  validate({ body: enableTwoFactorDto }),
  controller.enableTwoFactor,
);
router.post(
  '/2fa/disable',
  requireAuth,
  authSecurityLimiter,
  blockInSupportSession('2FA Disable'),
  validate({ body: disableTwoFactorDto }),
  controller.disableTwoFactor,
);
router.post(
  '/2fa/verify',
  loginIpLimiter,
  customerMfaLimiter,
  validate({ body: verifyTwoFactorChallengeDto }),
  controller.verifyTwoFactorChallenge,
);
router.post(
  '/2fa/recovery-codes/regenerate',
  requireAuth,
  authSecurityLimiter,
  blockInSupportSession('Regenerate 2FA Recovery Codes'),
  validate({ body: regenerateRecoveryCodesDto }),
  controller.regenerateRecoveryCodes,
);
router.get('/2fa/status', sessionLimiter, requireAuth, controller.getTwoFactorStatus);

// --- Session Handoff ---
router.post(
  '/handoff',
  sessionLimiter,
  requireAuth,
  blockInSupportSession('Session Handoff'),
  validate({ body: createHandoffDto }),
  controller.createHandoff,
);
router.post(
  '/handoff/redeem',
  handoffRedeemLimiter,
  validate({ body: redeemHandoffDto }),
  controller.redeemHandoff,
);

// --- Impersonation ---
router.post(
  '/impersonate',
  requireCallerAuth,
  validate({ body: impersonateUserDto }),
  controller.impersonate,
);
router.post('/stop-impersonate', requireAuth, controller.stopImpersonate);

export default router;
