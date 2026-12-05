import dns from 'node:dns/promises';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import nodemailer from 'nodemailer';

import { env, isProd } from '@/config/env';
import { logger } from '@/config/logger';
import { cache } from '@/lib/cache';
import { decrypt } from '@/lib/crypto';
import * as emailRepo from '@/modules/email-templates/email-templates.repository';
import { tenantEmailRepo } from '@/modules/tenants/tenant-email.repository';

const ses = new SESv2Client({ region: env.AWS_REGION });

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  tenantId?: string;
  templateId?: string;
  templateSlug?: string;
  createdByMemberId?: string | null;
  departmentId?: string | null;
  shiftId?: string | null;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}

export interface SmtpConnectionOptions {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail?: string;
  fromName?: string;
}

/**
 * Validates whether a host points to a private, loopback, link-local, or cloud metadata network.
 * Used to protect against Server-Side Request Forgery (SSRF) during SMTP connection testing.
 */
export function isPrivateOrReservedHost(host: string): boolean {
  if (!host) return true;
  const normalized = host.trim().toLowerCase();
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal') ||
    normalized === '0.0.0.0' ||
    normalized === '::1'
  ) {
    return true;
  }

  // IPv4 checks
  const ipv4Match = normalized.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / AWS metadata
    if (a === 0) return true;
  }

  // IPv6 checks
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80')) {
    return true;
  }

  return false;
}

/**
 * Resolves the SMTP hostname via DNS and ensures none of the resolved IPs are private/reserved (anti-SSRF).
 */
export async function isPrivateOrReservedHostResolved(host: string): Promise<boolean> {
  if (isPrivateOrReservedHost(host)) return true;
  try {
    const records = await dns.lookup(host.trim(), { all: true });
    if (records.length === 0) return true;
    return records.some((r) => isPrivateOrReservedHost(r.address));
  } catch {
    return true;
  }
}

/**
 * Verifies that the provided SMTP credentials can successfully connect and authenticate.
 */
export async function verifySmtpConnection(
  options: SmtpConnectionOptions,
): Promise<{ success: boolean; message: string }> {
  if (await isPrivateOrReservedHostResolved(options?.host)) {
    return {
      success: false,
      message: 'SMTP host cannot be a private, loopback, or metadata address',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: options?.host,
      port: options?.port ?? 587,
      secure: options?.secure ?? false,
      auth: {
        user: options?.user,
        pass: options?.pass,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });

    await transporter.verify();
    return { success: true, message: 'SMTP connection verified successfully' };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to connect to SMTP server';
    logger.warn({ err, host: options?.host, port: options?.port }, 'SMTP verification failed');
    return { success: false, message };
  }
}

/**
 * Invalidates the Redis-cached tenant email configuration.
 */
export async function invalidateTenantEmailCache(tenantId: string): Promise<void> {
  if (!tenantId) return;
  await cache.del(`tenant-email:${tenantId}`);
}

function formatMailFrom(fromName: string | undefined, fromEmail: string): string {
  return fromName ? `"${fromName}" <${fromEmail}>` : fromEmail;
}

async function recordDeliveryAttempt(
  options: SendEmailOptions,
  normalizedTo: string,
  delivery: {
    status: 'SENT' | 'FAILED';
    provider?: string;
    providerMessageId?: string | null;
    lastError?: string;
  },
): Promise<void> {
  if (!options.tenantId) return;
  await emailRepo.recordEmailMessage({
    tenantId: options.tenantId,
    templateId: options.templateId ?? null,
    templateSlug: options.templateSlug ?? null,
    createdByMemberId: options.createdByMemberId ?? null,
    departmentId: options.departmentId ?? null,
    shiftId: options.shiftId ?? null,
    to: normalizedTo,
    subject: options.subject,
    status: delivery.status,
    ...(delivery.provider ? { provider: delivery.provider } : {}),
    ...(delivery.providerMessageId ? { providerMessageId: delivery.providerMessageId } : {}),
    ...(delivery.status === 'SENT' ? { sentAt: new Date() } : {}),
    ...(delivery.lastError ? { lastError: delivery.lastError } : {}),
    attempts: 1,
    relatedEntityType: options.relatedEntityType ?? null,
    relatedEntityId: options.relatedEntityId ?? null,
  });
}

async function checkEmailSuppressed(
  options: SendEmailOptions,
  normalizedTo: string,
): Promise<boolean> {
  if (!options.tenantId) return false;
  try {
    const isSuppressed = await emailRepo.isEmailSuppressed(options.tenantId, normalizedTo);
    if (!isSuppressed) return false;

    logger.warn(
      { to: normalizedTo, tenantId: options.tenantId, subject: options.subject },
      '[mailer] recipient is in suppression list, skipping delivery',
    );
    await recordDeliveryAttempt(options, normalizedTo, {
      status: 'FAILED',
      lastError: 'Recipient address is suppressed (bounced or complained)',
    });
    return true;
  } catch (suppErr) {
    logger.warn(
      { err: suppErr, to: normalizedTo, tenantId: options.tenantId },
      'Failed checking suppression list',
    );
    return false;
  }
}

async function trySendViaTenantSmtp(
  options: SendEmailOptions,
  normalizedTo: string,
): Promise<{ success: boolean; messageId?: string } | null> {
  const { tenantId, subject, html, text, fromName, fromEmail, replyTo } = options;
  if (!tenantId) return null;

  try {
    const tenantConfig = await cache.wrap(`tenant-email:${tenantId}`, 300, async () =>
      tenantEmailRepo.findTenantEmailConfig(tenantId),
    );

    if (
      !tenantConfig?.isEnabled ||
      !tenantConfig?.host ||
      !tenantConfig?.user ||
      !tenantConfig?.passwordEncrypted
    ) {
      return null;
    }

    let decryptedPass = '';
    try {
      decryptedPass = decrypt(tenantConfig.passwordEncrypted);
    } catch (decErr) {
      logger.error({ err: decErr, tenantId }, 'Failed to decrypt tenant SMTP password');
      return null;
    }
    if (!decryptedPass) return null;

    const tenantTransporter = nodemailer.createTransport({
      host: tenantConfig.host,
      port: tenantConfig.port ?? 587,
      secure: tenantConfig.secure ?? false,
      auth: { user: tenantConfig.user, pass: decryptedPass },
    });

    const effectiveFromName = fromName || tenantConfig.fromName || undefined;
    const effectiveFromEmail = fromEmail || tenantConfig.fromEmail;
    const effectiveReplyTo = replyTo || tenantConfig.replyTo || undefined;

    const info = await tenantTransporter.sendMail({
      from: formatMailFrom(effectiveFromName, effectiveFromEmail),
      to: normalizedTo,
      subject,
      html,
      text,
      replyTo: effectiveReplyTo,
    });

    const providerMessageId = info?.messageId || null;
    logger.info(
      { to: normalizedTo, subject, tenantId, host: tenantConfig.host, providerMessageId },
      '[mailer] sent via tenant SMTP',
    );
    await recordDeliveryAttempt(options, normalizedTo, {
      status: 'SENT',
      provider: 'tenant-smtp',
      providerMessageId,
    });
    return { success: true, messageId: providerMessageId ?? undefined };
  } catch (err: unknown) {
    logger.error(
      { err, tenantId, to: normalizedTo, subject },
      'Tenant SMTP delivery failed, falling back to system default',
    );
    return null;
  }
}

async function sendViaSystemSmtp(
  options: SendEmailOptions,
  normalizedTo: string,
): Promise<{ success: boolean; messageId?: string }> {
  const { subject, html, text, fromName, fromEmail, replyTo } = options;
  try {
    const systemTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? 587,
      secure: env.SMTP_SECURE ?? false,
      auth: { user: env.SMTP_USER!, pass: env.SMTP_PASS! },
    });

    const effectiveFromName = fromName || env.SMTP_FROM_NAME || undefined;
    const effectiveFromEmail = fromEmail || env.SMTP_FROM_EMAIL || env.SMTP_USER!;
    const info = await systemTransporter.sendMail({
      from: formatMailFrom(effectiveFromName, effectiveFromEmail),
      to: normalizedTo,
      subject,
      html,
      text,
      replyTo: replyTo || undefined,
    });

    const providerMessageId = info?.messageId || null;
    logger.info(
      { to: normalizedTo, subject, host: env.SMTP_HOST, providerMessageId },
      '[mailer] sent via system SMTP',
    );
    await recordDeliveryAttempt(options, normalizedTo, {
      status: 'SENT',
      provider: 'system-smtp',
      providerMessageId,
    });
    return { success: true, messageId: providerMessageId ?? undefined };
  } catch (sysErr: unknown) {
    logger.error({ err: sysErr, to: normalizedTo, subject }, 'System SMTP delivery failed');
    await recordDeliveryAttempt(options, normalizedTo, {
      status: 'FAILED',
      provider: 'system-smtp',
      lastError: sysErr instanceof Error ? sysErr.message : 'System SMTP delivery failed',
    });
    throw sysErr;
  }
}

async function sendViaAwsSes(
  options: SendEmailOptions,
  normalizedTo: string,
): Promise<{ success: boolean; messageId?: string }> {
  const { subject, html, fromName, fromEmail, replyTo } = options;
  try {
    const sesEmail = fromEmail || env.SES_FROM_EMAIL!;
    const sesRes = await ses.send(
      new SendEmailCommand({
        FromEmailAddress: formatMailFrom(fromName, sesEmail),
        Destination: { ToAddresses: [normalizedTo] },
        ReplyToAddresses: replyTo ? [replyTo] : undefined,
        Content: { Simple: { Subject: { Data: subject }, Body: { Html: { Data: html } } } },
      }),
    );
    const providerMessageId = sesRes.MessageId || null;
    logger.info({ to: normalizedTo, subject, providerMessageId }, '[mailer] sent via AWS SES v2');
    await recordDeliveryAttempt(options, normalizedTo, {
      status: 'SENT',
      provider: 'aws-ses',
      providerMessageId,
    });
    return { success: true, messageId: providerMessageId ?? undefined };
  } catch (sesErr: unknown) {
    logger.error({ err: sesErr, to: normalizedTo, subject }, 'AWS SES delivery failed');
    await recordDeliveryAttempt(options, normalizedTo, {
      status: 'FAILED',
      provider: 'aws-ses',
      lastError: sesErr instanceof Error ? sesErr.message : 'AWS SES delivery failed',
    });
    throw sesErr;
  }
}

/**
 * Sends an email using:
 * 1. Tenant-specific SMTP configuration if `tenantId` is supplied and configured.
 * 2. System SMTP (if configured or EMAIL_PROVIDER is 'smtp').
 * 3. AWS SES v2 in production.
 * 4. Logs to console/logger in development if no live transport is active.
 *
 * Verifies recipient against tenant suppression list and records delivery attempt in email_messages.
 */
export async function sendEmail(options: SendEmailOptions): Promise<{
  success: boolean;
  messageId?: string;
  skippedSuppressed?: boolean;
}> {
  const normalizedTo = options.to.toLowerCase().trim();

  if (await checkEmailSuppressed(options, normalizedTo)) {
    return { success: false, skippedSuppressed: true };
  }

  const tenantResult = await trySendViaTenantSmtp(options, normalizedTo);
  if (tenantResult) {
    return tenantResult;
  }

  const useSystemSmtp =
    (env.EMAIL_PROVIDER === 'smtp' || (env.SMTP_HOST && !env.SES_FROM_EMAIL)) &&
    Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  if (useSystemSmtp) {
    return sendViaSystemSmtp(options, normalizedTo);
  }

  if (isProd && (options.fromEmail || env.SES_FROM_EMAIL)) {
    return sendViaAwsSes(options, normalizedTo);
  }

  logger.info(
    {
      to: normalizedTo,
      subject: options.subject,
      tenantId: options.tenantId,
      fromName: options.fromName,
      fromEmail: options.fromEmail,
      replyTo: options.replyTo,
    },
    '[mailer] (not sent: non-prod or no live email provider configured)',
  );

  await recordDeliveryAttempt(options, normalizedTo, {
    status: 'SENT',
    provider: 'dev-console',
  });

  return { success: true, messageId: `dev-${Date.now()}` };
}
