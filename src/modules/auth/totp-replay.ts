import type { TOTP } from 'otpauth';

import { redis } from '@/config/redis';

/** A time step is single-use across all challenges and security operations for one account. */
export async function consumeTotpCode(
  totp: TOTP,
  code: string,
  scope: 'user' | 'staff',
  subjectId: string,
): Promise<number | null> {
  const timestamp = Date.now();
  const delta = totp.validate({ token: code.trim(), timestamp, window: 1 });
  if (delta === null) return null;
  const counter = Math.floor(timestamp / (totp.period * 1000)) + delta;
  const claimed = await redis.set(
    `totp:used:${scope}:${subjectId}:${counter}`,
    '1',
    'EX',
    totp.period * 4,
    'NX',
  );
  return claimed === 'OK' ? delta : null;
}
