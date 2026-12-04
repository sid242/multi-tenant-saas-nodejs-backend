import { randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';
import { domainToASCII } from 'node:url';

import { assertTenantScope } from '@/db/tenancy/context';
import { safeEqual } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import { ssoDomainRepo } from './sso-domains.repository';

const personalDomains = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'yahoo.co.uk',
  'aol.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'mail.com',
  'yandex.com',
  'gmx.com',
  'zoho.com',
]);

/**
 * Normalizes sso domain.
 * @param input - Input parameter.
 */
export function normalizeSsoDomain(input: string): string {
  const domain = domainToASCII(input.trim().toLowerCase());
  if (
    !domain ||
    domain.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ||
    personalDomains.has(domain)
  ) {
    throw AppError.badRequest(
      'Use an organisation-owned domain; personal email domains are not supported for SSO',
    );
  }
  return domain;
}

/**
 * Lists sso domains.
 * @param tenantId - Input parameter.
 */
export async function listSsoDomains(tenantId: string) {
  assertTenantScope(tenantId);
  return ssoDomainRepo.list(tenantId);
}

/**
 * Handles claim sso domain.
 * @param tenantId - Input parameter.
 * @param input - Input parameter.
 * @param userId - Input parameter.
 */
export async function claimSsoDomain(tenantId: string, input: string, userId: string) {
  assertTenantScope(tenantId);
  const domain = normalizeSsoDomain(input);
  const owner = await ssoDomainRepo.verifiedOwner(domain);
  if (owner && owner.tenantId !== tenantId)
    throw AppError.conflict('Domain is already owned by another workspace');
  const record = await ssoDomainRepo.create(
    tenantId,
    domain,
    `foundation-sso=${randomBytes(32).toString('hex')}`,
  );
  const result = record ?? (await listSsoDomains(tenantId)).find((item) => item.domain === domain);
  if (!result) throw AppError.internal('Unable to create domain verification challenge');
  await logSecurityEvent({ tenantId, userId, action: 'SSO_DOMAIN_CLAIMED', metadata: { domain } });
  return result;
}

/**
 * Verifies sso domain.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param userId - Input parameter.
 */
export async function verifySsoDomain(tenantId: string, id: string, userId: string) {
  assertTenantScope(tenantId);
  const record = await ssoDomainRepo.find(tenantId, id);
  if (!record) throw AppError.notFound('Domain challenge not found');
  let entries: string[][];
  try {
    entries = await dns.resolveTxt(`_foundation-sso.${record.domain}`);
  } catch {
    throw AppError.badRequest('DNS TXT record is not available yet; check the record and retry');
  }
  if (!entries.some((entry) => safeEqual(entry.join(''), record.verificationToken)))
    throw AppError.badRequest('DNS TXT record does not match the verification challenge');
  let verified;
  try {
    verified = await ssoDomainRepo.verify(tenantId, id);
  } catch (error) {
    const code = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
    if (code && typeof code === 'object' && 'code' in code && code.code === '23505')
      throw AppError.conflict('Domain is already owned by another workspace');
    throw error;
  }
  await logSecurityEvent({
    tenantId,
    userId,
    action: 'SSO_DOMAIN_VERIFIED',
    metadata: { domain: record.domain },
  });
  return verified;
}

/**
 * Removes sso domain.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param userId - Input parameter.
 */
export async function removeSsoDomain(tenantId: string, id: string, userId: string) {
  assertTenantScope(tenantId);
  const record = await ssoDomainRepo.remove(tenantId, id);
  if (!record) throw AppError.notFound('Domain challenge not found');
  await logSecurityEvent({
    tenantId,
    userId,
    action: 'SSO_DOMAIN_REMOVED',
    metadata: { domain: record.domain },
  });
  return { removed: true };
}

/**
 * Asserts verified sso domain.
 * @param tenantId - Input parameter.
 * @param domain - Input parameter.
 */
export async function assertVerifiedSsoDomain(tenantId: string, domain: string): Promise<void> {
  const record = await ssoDomainRepo.verifiedOwner(domain);
  if (!record || record.tenantId !== tenantId)
    throw AppError.forbidden(
      'Email domain must be verified for this workspace before SSO is allowed',
    );
}
