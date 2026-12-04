import jwt from 'jsonwebtoken';

import { env } from '@/config/env';

import { createStaffSession } from './staff-sessions.repository';

/**
 * Issues staff token.
 * @param staff - Input parameter.
 * @param roleKey - Input parameter.
 * @param ipAddress - Input parameter.
 * @param userAgent - Input parameter.
 * @param enrollment - Input parameter.
 */
export async function issueStaffToken(
  staff: { id: string; email: string; roleId: string },
  roleKey: string,
  ipAddress?: string,
  userAgent?: string,
  enrollment = false,
): Promise<string> {
  const ttlSeconds = enrollment ? 5 * 60 : 60 * 60;
  const sessionId = await createStaffSession(
    staff.id,
    new Date(Date.now() + ttlSeconds * 1000),
    ipAddress,
    userAgent,
  );
  return jwt.sign(
    {
      email: staff.email,
      type: 'PLATFORM_STAFF',
      typ: enrollment ? 'ENROLL_2FA' : 'STAFF',
      roleKey,
      roleId: staff.roleId,
    },
    env.JWT_PLATFORM_SECRET,
    {
      subject: staff.id,
      jwtid: sessionId,
      audience: enrollment ? 'platform-enrollment' : 'platform-api',
      expiresIn: ttlSeconds,
    },
  );
}
