import { randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { z } from 'zod';

import { env } from '@/config/env';
import { redis } from '@/config/redis';
import { decrypt, encrypt } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { isStaffSessionActive } from '@/modules/platform/identity/staff-sessions.repository';
import { loadActiveSupportAccess } from '@/modules/platform/support-access/support-access';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';

import { assertAccessTokenActive, verifyAccessToken, verifySupportToken } from './tokens';

export const socketTicketDto = z
  .object({
    scope: z.enum(['tenant', 'platform']),
    workspaceSlug: z
      .string()
      .min(1)
      .max(63)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
  })
  .strict()
  .refine((value) => value.scope !== 'platform' || !value.workspaceSlug);
const storedTicketSchema = z
  .object({
    scope: z.enum(['tenant', 'platform']),
    workspaceSlug: z.string().optional(),
    credential: z.string(),
  })
  .strict();
const signingKey = () => new TextEncoder().encode(env.JWT_ACCESS_SECRET);

/** The API credential remains encrypted in Redis and never reaches page JavaScript. */
export async function issueSocketTicket(
  token: string,
  input: z.infer<typeof socketTicketDto>,
): Promise<string> {
  const scope = socketTicketDto.parse(input);
  let subject: string | undefined;
  if (scope.scope === 'platform') {
    const claims = jwt.verify(token, env.JWT_PLATFORM_SECRET, {
      audience: 'platform-api',
      algorithms: ['HS256'],
    }) as JwtPayload;
    if (
      claims.typ !== 'STAFF' ||
      !claims.sub ||
      !claims.jti ||
      !(await isStaffSessionActive(claims.sub, claims.jti))
    )
      throw AppError.unauthorized();
    subject = claims.sub;
  } else {
    try {
      const claims = verifySupportToken(token);
      const { tenant, session } = await loadActiveSupportAccess(claims);
      if (scope.workspaceSlug !== tenant.slug) throw AppError.unauthorized();
      subject = session.staffId;
    } catch {
      const claims = verifyAccessToken(token);
      await assertAccessTokenActive(claims);
      if (!claims.sub) throw AppError.unauthorized();
      subject = claims.sub;
      if (scope.workspaceSlug) {
        const tenant = await tenantsRepo.findTenantBySlug(scope.workspaceSlug);
        if (!tenant || tenant.deletedAt || !['ACTIVE', 'TRIALING'].includes(tenant.status))
          throw AppError.unauthorized();
        const member = await tenantsRepo.findTenantMember(tenant.id, subject);
        if (!member || member.status !== 'ACTIVE') throw AppError.unauthorized();
      }
    }
  }
  const id = randomUUID();
  await redis.set(
    `auth:socket-ticket:${id}`,
    JSON.stringify({ ...scope, credential: encrypt(token) }),
    'EX',
    60,
  );
  return new SignJWT({
    typ: 'SOCKET',
    scope: scope.scope,
    workspaceSlug: scope.workspaceSlug ?? null,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience('socket')
    .setSubject(subject)
    .setJti(id)
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(signingKey());
}

/**
 * Atomically consume a single-use socket ticket bound to the requested connection surface.
 * @param ticket Signed socket-only ticket issued by issueSocketTicket.
 * @param scope Expected tenant or platform surface; platform tickets have no workspace slug.
 * @param workspaceSlug Expected workspace binding; omit only for an unbound connection.
 * @returns The decrypted API credential for subsequent durable-session authentication.
 * @throws For invalid signatures, expiry, missing/reused Redis records, mismatched bindings,
 * invalid stored payloads, decryption failures or Redis errors. Consumption is never rolled back.
 */
export async function consumeSocketTicket(
  ticket: string,
  scope: 'tenant' | 'platform',
  workspaceSlug?: string,
): Promise<string> {
  const { payload } = await jwtVerify(ticket, signingKey(), {
    audience: 'socket',
    algorithms: ['HS256'],
  });
  if (
    payload.typ !== 'SOCKET' ||
    !payload.jti ||
    payload.scope !== scope ||
    (payload.workspaceSlug ?? undefined) !== workspaceSlug
  )
    throw AppError.unauthorized();
  const raw = await redis.getdel(`auth:socket-ticket:${payload.jti}`);
  if (!raw) throw AppError.unauthorized();
  const stored = storedTicketSchema.parse(JSON.parse(raw));
  if (stored.scope !== scope || stored.workspaceSlug !== workspaceSlug)
    throw AppError.unauthorized();
  return decrypt(stored.credential);
}
