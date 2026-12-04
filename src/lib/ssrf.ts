import { lookup } from 'node:dns';
import dns from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import net from 'node:net';

import { AppError } from '@/lib/errors';

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }

  const [b0, b1, b2] = parts;

  // 0.0.0.0/8 (current network)
  if (b0 === 0) return true;
  // 10.0.0.0/8 (private)
  if (b0 === 10) return true;
  // 127.0.0.0/8 (loopback)
  if (b0 === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (b0 === 169 && b1 === 254) return true;
  // 172.16.0.0/12 (private: 172.16.0.0 - 172.31.255.255)
  if (b0 === 172 && b1 !== undefined && b1 >= 16 && b1 <= 31) return true;
  // 192.168.0.0/16 (private)
  if (b0 === 192 && b1 === 168) return true;
  if (b0 === 100 && b1 !== undefined && b1 >= 64 && b1 <= 127) return true;
  if (b0 === 192 && b1 === 0 && (b2 === 0 || b2 === 2)) return true;
  if (b0 === 192 && b1 === 88 && b2 === 99) return true;
  if (b0 === 198 && (b1 === 18 || b1 === 19 || (b1 === 51 && b2 === 100))) return true;
  if (b0 === 203 && b1 === 0 && b2 === 113) return true;
  // 224.0.0.0/4 (multicast: 224.0.0.0 - 239.255.255.255)
  if (b0 !== undefined && b0 >= 224 && b0 <= 239) return true;
  // 240.0.0.0/4 (reserved/future use)
  if (b0 !== undefined && b0 >= 240) return true;

  return false;
}

function isPrivateIpv6(ip: string): boolean {
  let normalized: string;
  try {
    normalized = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return true;
  }

  // Accept only ordinary global unicast. Exclude mapped, transition, documentation
  // and special-purpose ranges rather than letting IPv4 restrictions be bypassed.
  if (!/^[23][0-9a-f]{3}:/.test(normalized)) return true;
  const secondGroup = Number.parseInt(normalized.split(':')[1] || '0', 16);
  if (
    (normalized.startsWith('2001:') && [0, 2, 0xdb8, 0x10, 0x20].includes(secondGroup)) ||
    normalized.startsWith('2002:')
  )
    return true;

  return false;
}

/**
 * Checks whether disallowed ip.
 * @param ip - Input parameter.
 */
export function isDisallowedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) return isPrivateIpv6(ip);
  return true; // Not a valid IP
}

export interface ValidateWebhookUrlOptions {
  allowLocalhostInDev?: boolean;
}

/**
 * Validates a destination URL against SSRF vulnerabilities.
 * Enforces HTTPS, resolves DNS, and blocks local/private/cloud-metadata addresses.
 */
export async function assertSafeWebhookUrl(
  rawUrl: string,
  options: ValidateWebhookUrlOptions = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw AppError.badRequest('Invalid webhook destination URL format');
  }

  const isLocalDev = process.env.NODE_ENV !== 'production' && Boolean(options.allowLocalhostInDev);

  if (parsed.protocol !== 'https:') {
    if (!isLocalDev || parsed.protocol !== 'http:') {
      throw AppError.badRequest('Webhook destination URL must use HTTPS');
    }
  }

  if (parsed.username || parsed.password) {
    throw AppError.badRequest('Webhook URL must not contain embedded user credentials');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

  // If localhost is allowed for testing
  if (isLocalDev && (hostname === 'localhost' || hostname === '127.0.0.1')) {
    return parsed;
  }

  // Check if hostname is a raw IP literal
  if (net.isIP(hostname)) {
    if (isDisallowedIp(hostname)) {
      throw AppError.badRequest(
        'Webhook destination points to a restricted local, private, or metadata address',
      );
    }
    return parsed;
  }

  // Resolve DNS to verify all destination IPs
  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (!addresses || addresses.length === 0) {
      throw AppError.badRequest(`Could not resolve hostname "${hostname}"`);
    }

    for (const entry of addresses) {
      if (isDisallowedIp(entry.address)) {
        throw AppError.badRequest(
          `Webhook hostname "${hostname}" resolves to a restricted internal address (${entry.address})`,
        );
      }
    }
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    throw AppError.badRequest(`DNS resolution failed for hostname "${hostname}"`);
  }

  return parsed;
}

/** Bounded HTTP transport: the address validated by lookup is the address used by TLS. */
export async function safeFetch(
  input: string | URL,
  init: RequestInit = {},
  options: { allowHttpInDev?: boolean } = {},
): Promise<Response> {
  const url = new URL(input);
  const local =
    process.env.NODE_ENV !== 'production' &&
    options.allowHttpInDev === true &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  // Keep URL validation separate from DNS resolution; connection-time lookup below
  // prevents a second DNS resolution from rebinding a previously approved host.
  if (
    url.username ||
    url.password ||
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
  ) {
    throw AppError.badRequest('Insecure URL protocol or credentials. HTTPS is required.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (
    !local &&
    (hostname.endsWith('.local') ||
      hostname.endsWith('.localhost') ||
      hostname === 'localhost' ||
      (net.isIP(hostname) && isDisallowedIp(hostname)))
  ) {
    throw AppError.badRequest('SSRF blocked: destination is not public');
  }
  if (
    init.body !== undefined &&
    init.body !== null &&
    typeof init.body !== 'string' &&
    !(init.body instanceof URLSearchParams) &&
    !(init.body instanceof Uint8Array)
  ) {
    throw AppError.badRequest('Unsupported safe-fetch request body');
  }
  return new Promise<Response>((resolve, reject) => {
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = transport(
      url,
      {
        method: init.method ?? 'GET',
        headers: Object.fromEntries(new Headers(init.headers)),
        signal: init.signal ?? undefined,
        /**
         * Handles lookup.
         * @param host - Input parameter.
         * @param lookupOptions - Input parameter.
         * @param callback - Input parameter.
         */
        lookup(host, lookupOptions, callback) {
          lookup(host, { ...lookupOptions, all: true }, (error, addresses) => {
            if (error) return callback(error, []);
            const first = addresses[0];
            if (!first || (!local && addresses.some((entry) => isDisallowedIp(entry.address)))) {
              return callback(AppError.badRequest('SSRF blocked: destination is not public'), []);
            }
            if (lookupOptions.all) callback(null, addresses);
            else callback(null, first.address, first.family);
          });
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 1_048_576)
            response.destroy(AppError.badRequest('Identity provider response exceeds size limit'));
          else chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(response.headers)) {
            if (value !== undefined)
              headers.set(name, Array.isArray(value) ? value.join(', ') : value);
          }
          const status = response.statusCode ?? 502;
          resolve(
            new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), {
              status,
              headers,
            }),
          );
        });
      },
    );
    const timeout = setTimeout(
      () => request.destroy(AppError.badRequest('Identity provider request timed out')),
      10_000,
    );
    request.on('close', () => clearTimeout(timeout));
    request.on('error', reject);
    request.end(init.body instanceof URLSearchParams ? init.body.toString() : init.body);
  });
}
