import { createHash, verify, X509Certificate } from 'node:crypto';
import { lookup } from 'node:dns';
import { get } from 'node:https';

import { AppError } from '@/lib/errors';
import { isDisallowedIp } from '@/lib/ssrf';

import type { BounceWebhookDto } from './email-templates.dto';

const certificates = new Map<string, { pem: string; expires: number }>();

/**
 * Handles claim sns message.
 * @param replayKey - Input parameter.
 * @param store - Input parameter.
 */
export async function claimSnsMessage(
  replayKey: string,
  store: {
    set(key: string, value: string, expiry: 'EX', ttl: number, mode: 'NX'): Promise<string | null>;
  },
): Promise<void> {
  if ((await store.set(replayKey, '1', 'EX', 3600, 'NX')) !== 'OK') {
    throw AppError.conflict('SNS message already received');
  }
}

/** Fixed AWS canonical field order, including the final newline. */
export function snsSigningString(payload: BounceWebhookDto): string {
  const fields: Array<keyof BounceWebhookDto> =
    payload.Type === 'Notification'
      ? [
          'Message',
          'MessageId',
          ...(payload.Subject !== undefined ? ['Subject' as const] : []),
          'Timestamp',
          'TopicArn',
          'Type',
        ]
      : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return fields
    .map((field) => {
      const value = payload[field];
      if (typeof value !== 'string' || (field !== 'Subject' && !value)) {
        throw AppError.forbidden('Incomplete SNS signature envelope');
      }
      return `${field}\n${value}\n`;
    })
    .join('');
}

/**
 * Handles sns certificate url.
 * @param raw - Input parameter.
 * @param topicArn - Input parameter.
 */
export function snsCertificateUrl(raw: string, topicArn: string): URL {
  const topic =
    /^arn:(aws|aws-cn|aws-us-gov):sns:([a-z0-9-]+):\d{12}:[A-Za-z0-9_-]+(?:\.fifo)?$/.exec(
      topicArn,
    );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw AppError.forbidden('Invalid SNS SigningCertURL');
  }
  const suffix = topic?.[1] === 'aws-cn' ? 'amazonaws.com.cn' : 'amazonaws.com';
  if (
    !topic ||
    url.protocol !== 'https:' ||
    url.hostname !== `sns.${topic[2]}.${suffix}` ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/SimpleNotificationService-[a-zA-Z0-9-]+\.pem$/.test(url.pathname)
  ) {
    throw AppError.forbidden('Invalid SNS SigningCertURL');
  }
  return url;
}

async function loadCertificate(url: URL): Promise<string> {
  const cached = certificates.get(url.href);
  if (cached && cached.expires > Date.now()) return cached.pem;
  const pem = await new Promise<string>((resolve, reject) => {
    // Validate the actual DNS address used by TLS; redirects are never followed.
    const request = get(
      url,
      {
        /**
         * Handles lookup.
         * @param host - Input parameter.
         * @param options - Input parameter.
         * @param callback - Input parameter.
         */
        lookup(host, options, callback) {
          lookup(host, { ...options, all: true }, (error, addresses) => {
            if (error) return callback(error, []);
            if (!addresses.length || addresses.some(({ address }) => isDisallowedIp(address))) {
              return callback(new Error('SNS certificate resolved to a non-public address'), []);
            }
            const first = addresses[0];
            if (!first) return callback(new Error('SNS certificate DNS returned no addresses'), []);
            if (options.all) callback(null, addresses);
            else callback(null, first.address, first.family);
          });
        },
      },
      (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          reject(AppError.forbidden('Unable to retrieve SNS signing certificate'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 32_768) response.destroy(new Error('SNS certificate too large'));
          else chunks.push(chunk);
        });
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        response.on('error', reject);
      },
    );
    const timeout = setTimeout(
      () => request.destroy(new Error('SNS certificate request timed out')),
      5_000,
    );
    request.on('close', () => clearTimeout(timeout));
    request.on('error', reject);
  });
  const certificate = new X509Certificate(pem);
  const expiry = Date.parse(certificate.validTo);
  if (Date.parse(certificate.validFrom) > Date.now() || expiry <= Date.now()) {
    throw AppError.forbidden('Expired SNS signing certificate');
  }
  if (certificates.size >= 32) certificates.delete(certificates.keys().next().value ?? '');
  certificates.set(url.href, { pem, expires: Math.min(expiry, Date.now() + 3_600_000) });
  return pem;
}

/**
 * Verifies sns message.
 * @param payload - Input parameter.
 * @param allowedTopic - Input parameter.
 * @param certificateLoader - Input parameter.
 */
export async function verifySnsMessage(
  payload: BounceWebhookDto,
  allowedTopic: string | undefined,
  certificateLoader: (url: URL) => Promise<string> = loadCertificate,
): Promise<string> {
  if (!allowedTopic || payload.TopicArn !== allowedTopic)
    throw AppError.forbidden('Invalid SNS TopicArn');
  if (payload.Type !== 'Notification' && payload.Type !== 'SubscriptionConfirmation')
    throw AppError.forbidden('Unsupported SNS message type');
  const timestamp = Date.parse(payload.Timestamp ?? '');
  if (
    !Number.isFinite(timestamp) ||
    timestamp < Date.now() - 900_000 ||
    timestamp > Date.now() + 60_000
  ) {
    throw AppError.forbidden('SNS message timestamp outside allowed window');
  }
  const canonical = snsSigningString(payload);
  if (
    !payload.MessageId ||
    payload.MessageId.length > 128 ||
    !payload.Signature ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(payload.Signature) ||
    !['1', '2'].includes(payload.SignatureVersion ?? '')
  )
    throw AppError.forbidden('Invalid SNS signature');
  const url = snsCertificateUrl(payload.SigningCertURL ?? '', allowedTopic);
  try {
    const pem = await certificateLoader(url);
    if (
      !verify(
        payload.SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1',
        Buffer.from(canonical),
        pem,
        Buffer.from(payload.Signature, 'base64'),
      )
    ) {
      throw AppError.forbidden('Invalid SNS signature');
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw AppError.forbidden('Unable to verify SNS signature');
  }
  return `email:sns:replay:${createHash('sha256').update(`${allowedTopic}:${payload.MessageId}`).digest('hex')}`;
}
