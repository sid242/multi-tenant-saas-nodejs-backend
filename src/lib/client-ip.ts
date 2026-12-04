import { isIP } from 'node:net';
import type { Request } from 'express';
import ipaddr from 'ipaddr.js';

import { hasValidBffSecret } from './bff-secret';

/**
 * Normalizes ip.
 * @param value - Input parameter.
 */
export function normalizeIp(value?: string): string | undefined {
  if (!value || !isIP(value.trim())) return undefined;
  try {
    return ipaddr.process(value.trim()).toString();
  } catch {
    return undefined;
  }
}

/** Express resolves direct requests using the configured proxy boundary. Only our BFF may override it. */
export function getClientIp(req: Request): string | undefined {
  const forwarded = req.headers?.['x-client-ip'];
  if (typeof forwarded === 'string' && hasValidBffSecret(req)) {
    const normalized = normalizeIp(forwarded);
    if (normalized) return normalized;
  }
  return normalizeIp(req.ip);
}

/**
 * Checks whether valid ip range.
 * @param value - Input parameter.
 */
export function isValidIpRange(value: string): boolean {
  const [address, prefix, extra] = value.trim().split('/');
  if (!address || extra !== undefined || !isIP(address)) return false;
  if (prefix === undefined) return true;
  return /^\d+$/.test(prefix) && Number(prefix) <= (isIP(address) === 4 ? 32 : 128);
}

/**
 * Checks whether ip allowed.
 * @param clientIp - Input parameter.
 * @param allowedRanges - Input parameter.
 */
export function isIpAllowed(
  clientIp: string | undefined,
  allowedRanges: readonly string[],
): boolean {
  const normalized = normalizeIp(clientIp);
  if (!normalized) return false;
  const address = ipaddr.process(normalized);
  return allowedRanges.some((entry) => {
    if (!isValidIpRange(entry)) return false;
    const value = entry.trim();
    if (!value.includes('/')) return normalizeIp(value) === normalized;
    try {
      const [network, prefix] = ipaddr.parseCIDR(value);
      if (address instanceof ipaddr.IPv4 && network instanceof ipaddr.IPv4)
        return address.match(network, prefix);
      if (address instanceof ipaddr.IPv6 && network instanceof ipaddr.IPv6)
        return address.match(network, prefix);
      if (
        address instanceof ipaddr.IPv4 &&
        network instanceof ipaddr.IPv6 &&
        network.isIPv4MappedAddress() &&
        prefix >= 96
      )
        return address.match(network.toIPv4Address(), prefix - 96);
      return false;
    } catch {
      return false;
    }
  });
}
