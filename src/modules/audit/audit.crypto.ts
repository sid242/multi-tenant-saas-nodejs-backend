import crypto from 'node:crypto';

export interface CanonicalAuditData {
  tenantId?: string | null;
  action: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorType?: string | null;
  source?: string | null;
  result?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  createdAt: Date | string;
}

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

/**
 * Computes a tamper-evident SHA-256 (or HMAC-SHA256 when `AUDIT_HMAC_SECRET` is configured)
 * hash chaining an audit log row to its predecessor.
 * If prevHash is null/empty, the constant GENESIS_HASH is used as root.
 */
export function computeAuditRowHash(
  prevHash: string | null | undefined,
  row: CanonicalAuditData,
): string {
  const effectivePrev = prevHash?.trim() || GENESIS_HASH;
  const canonicalString = [
    effectivePrev,
    row.tenantId ?? '',
    row.action,
    row.actorUserId ?? '',
    row.actorEmail ?? '',
    row.actorType ?? 'USER',
    row.source ?? 'DIRECT',
    row.result ?? 'SUCCESS',
    row.entityType ?? '',
    row.entityId ?? '',
    row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  ].join('|');

  const hmacKey = process.env.AUDIT_HMAC_SECRET;
  if (hmacKey && hmacKey.length >= 16) {
    return crypto.createHmac('sha256', hmacKey).update(canonicalString, 'utf8').digest('hex');
  }
  return crypto.createHash('sha256').update(canonicalString, 'utf8').digest('hex');
}

/**
 * Computes an HMAC-signed external anchor digest for the latest rowHash in a tenant chain.
 */
export function computeAuditChainAnchor(
  tenantId: string,
  latestRowHash: string,
  secret = process.env.AUDIT_HMAC_SECRET ?? process.env.ENCRYPTION_KEY ?? '',
): string {
  if (!secret) {
    return crypto.createHash('sha256').update(`${tenantId}|${latestRowHash}`, 'utf8').digest('hex');
  }
  return crypto
    .createHmac('sha256', secret)
    .update(`${tenantId}|${latestRowHash}`, 'utf8')
    .digest('hex');
}
