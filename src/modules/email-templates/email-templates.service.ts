import type { IncomingHttpHeaders } from 'node:http';
import { and, desc, eq, ilike } from 'drizzle-orm';
import sanitizeHtml from 'sanitize-html';

import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { redis } from '@/config/redis';
import {
  emailMessages,
  emailTemplates,
  tenantMembers,
  users,
  type EmailMessage,
  type EmailSuppression,
  type EmailTemplate,
  type EmailTemplateVersion,
} from '@/db/schema/index';
import { primaryDbHandle, tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { incrementFixedWindow } from '@/lib/cache';
import { safeEqual } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { sendEmail } from '@/lib/mailer';
import { generateSlug } from '@/lib/utils';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import {
  createEmailTemplateDto,
  sesFeedbackDto,
  type BounceWebhookDto,
  type CreateEmailTemplateDto,
  type CreateEmailTemplateInput,
  type CreateSuppressionDto,
  type ListDeliveryLogsQueryDto,
  type ListEmailTemplatesQueryDto,
  type ListSuppressionsQueryDto,
  type TestSendEmailTemplateDto,
  type UpdateEmailTemplateDto,
} from './email-templates.dto';
import * as repo from './email-templates.repository';
import { claimSnsMessage, verifySnsMessage } from './sns-verifier';

// ---------------------------------------------------------------------------
// Constants & Security Rules
// ---------------------------------------------------------------------------

const MAX_HTML_SIZE_BYTES = 512 * 1024; // 512 KB
const MAX_TEST_SENDS_PER_DAY = 25;

export const SYSTEM_TEMPLATE_REQUIRED_VARS: Record<string, string[]> = {
  'verify-email': ['link', 'verificationUrl'],
  'password-reset': ['link', 'resetUrl'],
  'magic-link': ['link', 'loginUrl'],
  'tenant-invite': ['link', 'inviteUrl'],
};

// ---------------------------------------------------------------------------
// HTML Sanitisation & Variable Rendering
// ---------------------------------------------------------------------------

/**
 * Handles escape html.
 * @param value - Input parameter.
 */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_EMAIL_HTML_TAGS = [
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'div',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strong',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
];

function isSafeEmailUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return (
    lower.startsWith('#') ||
    lower.startsWith('/') ||
    /^https?:/.test(lower) ||
    /^mailto:/.test(lower)
  );
}

/**
 * Handles sanitize html content.
 * @param html - Input parameter.
 */
export function sanitizeHtmlContent(html: string): string {
  if (!html) return '';

  const byteLength = Buffer.byteLength(html, 'utf8');
  if (byteLength > MAX_HTML_SIZE_BYTES) {
    throw AppError.badRequest(
      `HTML content exceeds maximum allowed size of 512 KB (${Math.round(byteLength / 1024)} KB provided)`,
    );
  }

  return sanitizeHtml(html, {
    allowedTags: SAFE_EMAIL_HTML_TAGS,
    allowedAttributes: {
      '*': ['class', 'title', 'align', 'valign'],
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      table: ['width', 'cellpadding', 'cellspacing', 'border'],
      td: ['width', 'colspan', 'rowspan'],
      th: ['width', 'colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      a: (_tagName, attribs) => {
        const href = attribs.href;
        if (href && !isSafeEmailUrl(href)) {
          return {
            tagName: 'a',
            attribs: { ...attribs, href: '#' },
          };
        }
        return { tagName: 'a', attribs };
      },
    },
  });
}

/**
 * Extracts variables.
 * @param html - Input parameter.
 * @param subject - Input parameter.
 */
export function extractVariables(html: string, subject = ''): string[] {
  const combined = `${html} ${subject}`;
  const matches = combined.match(/\{\{\{?([a-zA-Z0-9_.]+)\}?\}\}/g) || [];
  return Array.from(new Set(matches.map((m) => m.replace(/^\{\{\{?|\}?\}\}$/g, '').trim()))).filter(
    Boolean,
  );
}

function resolveNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in acc) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, obj);
}

/**
 * Renders variables.
 * @param template - Input parameter.
 * @param variables - Input parameter.
 */
export function renderVariables(template: string, variables: Record<string, unknown>): string {
  if (!template) return '';

  // 1. First replace raw/unescaped triple braces {{{key}}}
  let result = template.replace(/\{\{\{([a-zA-Z0-9_.]+)\}\}\}/g, (match, key) => {
    const val = resolveNestedValue(variables, key);
    return val != null ? String(val) : match;
  });

  // 2. Then replace HTML-escaped double braces {{key}}
  result = result.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (match, key) => {
    const val = resolveNestedValue(variables, key);
    return val != null ? escapeHtml(String(val)) : match;
  });

  return result;
}

function validateSystemTemplateVariables(slug: string, html: string, subject = ''): void {
  const requiredCandidates = SYSTEM_TEMPLATE_REQUIRED_VARS[slug];
  if (!requiredCandidates || requiredCandidates.length === 0) {
    return;
  }

  const variables = extractVariables(html, subject);
  const hasAtLeastOne = requiredCandidates.some((reqVar) => variables.includes(reqVar));

  if (!hasAtLeastOne) {
    throw AppError.badRequest(
      `System template '${slug}' must include at least one required variable: ${requiredCandidates.map((v) => `{{${v}}}`).join(' or ')}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Template CRUD
// ---------------------------------------------------------------------------

/**
 * Lists templates.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function listTemplates(
  tenantId: string,
  options: Partial<ListEmailTemplatesQueryDto> = {},
) {
  return repo.findTemplatesByTenant(tenantId, options);
}

/**
 * Retrieves template.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function getTemplate(id: string, tenantId: string): Promise<EmailTemplate> {
  const template = await repo.findTemplateById(id, tenantId);
  if (!template) {
    throw AppError.notFound('Email template not found');
  }
  return template;
}

/**
 * Creates template.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param rawData - Input parameter.
 */
export async function createTemplate(
  tenantId: string,
  userId: string,
  rawData: CreateEmailTemplateInput,
): Promise<EmailTemplate> {
  const data = createEmailTemplateDto.parse(rawData);
  const baseSlug = data.slug || generateSlug(data.name);
  let finalSlug = baseSlug;

  const existing = await repo.findTemplateBySlug(finalSlug, tenantId, data.locale ?? 'en');
  if (existing) {
    finalSlug = `${baseSlug}-${Date.now().toString().slice(-4)}`;
  }

  const sanitizedHtml = sanitizeHtmlContent(data.htmlContent);

  if (data.isSystemOverride || SYSTEM_TEMPLATE_REQUIRED_VARS[finalSlug]) {
    validateSystemTemplateVariables(finalSlug, sanitizedHtml, data.subject);
  }

  const detectedVariables = Array.from(
    new Set([...extractVariables(sanitizedHtml, data.subject), ...(data.variables || [])]),
  );

  return repo.createTemplate({
    tenantId,
    name: data.name,
    slug: finalSlug,
    locale: data.locale ?? 'en',
    subject: data.subject,
    category: data.category,
    status: data.status,
    description: data.description,
    senderName: data.senderName,
    fromEmail: data.fromEmail,
    replyTo: data.replyTo,
    htmlContent: sanitizedHtml,
    designJson: data.designJson,
    variables: detectedVariables,
    isSystemOverride: data.isSystemOverride ?? false,
    currentVersion: 1,
    createdById: userId,
    departmentId: data.departmentId,
    shiftId: data.shiftId,
  });
}

/**
 * Updates template.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param data - Input parameter.
 */
export async function updateTemplate(
  id: string,
  tenantId: string,
  userId: string,
  data: UpdateEmailTemplateDto,
): Promise<EmailTemplate> {
  return withTenantTransaction(tenantId, async () => {
    const existing = await getTemplate(id, tenantId);

    const html = data.htmlContent ? sanitizeHtmlContent(data.htmlContent) : existing.htmlContent;
    const subject = data.subject ?? existing.subject;
    const slug = data.slug ?? existing.slug;

    if (existing.isSystemOverride || data.isSystemOverride || SYSTEM_TEMPLATE_REQUIRED_VARS[slug]) {
      validateSystemTemplateVariables(slug, html, subject);
    }

    // Create version snapshot before updating
    await repo.createTemplateVersion({
      tenantId,
      templateId: existing.id,
      version: existing.currentVersion,
      subject: existing.subject,
      htmlContent: existing.htmlContent,
      designJson: existing.designJson,
      variables: existing.variables,
      createdById: userId,
    });

    const nextVersion = existing.currentVersion + 1;
    const detectedVariables = Array.from(
      new Set([
        ...extractVariables(html, subject),
        ...(data.variables || existing.variables || []),
      ]),
    );

    const updated = await repo.updateTemplate(
      id,
      tenantId,
      {
        ...data,
        htmlContent: html,
        variables: detectedVariables,
        currentVersion: nextVersion,
        lastPublishedAt: data.status === 'PUBLISHED' ? new Date() : existing.lastPublishedAt,
      },
      undefined,
      userId,
    );

    if (!updated) {
      throw AppError.notFound('Email template not found');
    }
    return updated;
  });
}

/**
 * Deletes template.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function deleteTemplate(id: string, tenantId: string): Promise<{ success: boolean }> {
  const existing = await getTemplate(id, tenantId);
  if (existing.isSystemOverride) {
    throw AppError.forbidden('System default templates cannot be deleted');
  }

  const deleted = await repo.deleteTemplate(id, tenantId);
  if (!deleted) {
    throw AppError.notFound('Email template not found');
  }
  return { success: true };
}

// ---------------------------------------------------------------------------
// Template Versions & Rollback
// ---------------------------------------------------------------------------

/**
 * Lists template versions.
 * @param templateId - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function listTemplateVersions(
  templateId: string,
  tenantId: string,
): Promise<EmailTemplateVersion[]> {
  await getTemplate(templateId, tenantId);
  return repo.findTemplateVersions(templateId, tenantId);
}

/**
 * Handles rollback template version.
 * @param templateId - Input parameter.
 * @param versionNumber - Input parameter.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 */
export async function rollbackTemplateVersion(
  templateId: string,
  versionNumber: number,
  tenantId: string,
  userId: string,
): Promise<EmailTemplate> {
  return withTenantTransaction(tenantId, async () => {
    const current = await getTemplate(templateId, tenantId);
    const targetVersion = await repo.findTemplateVersionByNumber(
      templateId,
      versionNumber,
      tenantId,
    );

    if (!targetVersion) {
      throw AppError.notFound(`Version ${versionNumber} not found for this template`);
    }

    // Snapshot current state
    await repo.createTemplateVersion({
      tenantId,
      templateId: current.id,
      version: current.currentVersion,
      subject: current.subject,
      htmlContent: current.htmlContent,
      designJson: current.designJson,
      variables: current.variables,
      createdById: userId,
    });

    const nextVersion = current.currentVersion + 1;

    const restored = await repo.updateTemplate(
      templateId,
      tenantId,
      {
        subject: targetVersion.subject,
        htmlContent: targetVersion.htmlContent,
        designJson: targetVersion.designJson,
        variables: targetVersion.variables,
        currentVersion: nextVersion,
      },
      undefined,
      userId,
    );

    if (!restored) {
      throw AppError.notFound('Failed to restore email template version');
    }
    return restored;
  });
}

export const rollbackVersion = rollbackTemplateVersion;

// ---------------------------------------------------------------------------
// Test Send with Abuse Prevention & Member Restriction
// ---------------------------------------------------------------------------

/**
 * Handles test send template.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param caller - Input parameter.
 * @param data - Input parameter.
 */
export async function testSendTemplate(
  id: string,
  tenantId: string,
  caller: { id: string; email?: string },
  data: TestSendEmailTemplateDto,
): Promise<{ success: boolean; message: string; renderedSubject: string }> {
  const targetEmail = data.to.toLowerCase().trim();

  // 1. Recipient security check: only caller's email or active members in the tenant
  let callerEmail = caller.email?.toLowerCase()?.trim();
  if (!callerEmail) {
    const [u] = await primaryDbHandle()
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, caller.id))
      .limit(1);
    callerEmail = u?.email?.toLowerCase()?.trim();
  }

  const isCaller = !!callerEmail && targetEmail === callerEmail;
  if (!isCaller) {
    const [member] = await tenantDb()
      .select({ id: tenantMembers.id })
      .from(tenantMembers)
      .innerJoin(users, eq(tenantMembers.userId, users.id))
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.status, 'ACTIVE'),
          ilike(users.email, targetEmail),
        ),
      )
      .limit(1);

    if (!member) {
      throw AppError.forbidden(
        'Test emails can only be sent to your own verified email or active members of this workspace',
      );
    }
  }

  // 2. Daily rate limit per tenant + user
  const rateLimitKey = `rate:email-test-send:${tenantId}:${caller.id}`;
  const currentCount = await incrementFixedWindow(redis, rateLimitKey, 86400);
  if (currentCount > MAX_TEST_SENDS_PER_DAY) {
    throw AppError.tooManyRequests(
      `Daily test email limit reached (${MAX_TEST_SENDS_PER_DAY}/day). Try again tomorrow.`,
    );
  }

  const template = await getTemplate(id, tenantId);

  const renderedSubject = `[TEST] ${renderVariables(template.subject, data.variables || {})}`;
  const renderedHtml = sanitizeHtmlContent(
    renderVariables(template.htmlContent, data.variables || {}),
  );

  const sendResult = await sendEmail({
    to: targetEmail,
    subject: renderedSubject,
    html: renderedHtml,
    tenantId,
    templateId: template.id,
    templateSlug: template.slug,
    createdByMemberId: template.createdByMemberId,
    departmentId: template.departmentId,
    shiftId: template.shiftId,
    fromName: template.senderName ?? undefined,
    fromEmail: template.fromEmail ?? undefined,
    replyTo: template.replyTo ?? undefined,
    relatedEntityType: 'EmailTemplate',
    relatedEntityId: template.id,
  });

  if (sendResult.skippedSuppressed) {
    throw AppError.badRequest(
      `Recipient ${targetEmail} is on the suppression list (bounced or unsubscribed) and cannot receive emails`,
    );
  }

  await logSecurityEvent({
    tenantId,
    userId: caller.id,
    actorType: 'USER',
    action: 'EMAIL_TEMPLATE_TEST_SEND',
    entityType: 'EmailTemplate',
    entityId: template.id,
    metadata: {
      recipient: targetEmail,
      templateSlug: template.slug,
      currentDailyCount: currentCount,
    },
  });

  return {
    success: true,
    message: `Test email sent to ${targetEmail}`,
    renderedSubject,
  };
}

// ---------------------------------------------------------------------------
// Delivery Logs & Messages
// ---------------------------------------------------------------------------

/**
 * Lists delivery logs.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function listDeliveryLogs(
  tenantId: string,
  options: Partial<ListDeliveryLogsQueryDto> = {},
) {
  return repo.findEmailMessagesByTenant(tenantId, options);
}

/**
 * Retrieves delivery log by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function getDeliveryLogById(id: string, tenantId: string): Promise<EmailMessage> {
  const message = await repo.findEmailMessageById(id, tenantId);
  if (!message) {
    throw AppError.notFound('Email delivery message record not found');
  }
  return message;
}

// ---------------------------------------------------------------------------
// Email Suppressions
// ---------------------------------------------------------------------------

/**
 * Lists suppressions.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function listSuppressions(
  tenantId: string,
  options: Partial<ListSuppressionsQueryDto> = {},
) {
  return repo.findSuppressionsByTenant(tenantId, options);
}

/**
 * Creates suppression.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function createSuppression(
  tenantId: string,
  data: CreateSuppressionDto,
  actorUserId?: string,
): Promise<EmailSuppression> {
  return repo.createSuppression(
    {
      tenantId,
      email: data.email,
      reason: data.reason,
      details: data.details,
      departmentId: data.departmentId,
      shiftId: data.shiftId,
    },
    undefined,
    actorUserId,
  );
}

/**
 * Deletes suppression.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function deleteSuppression(
  id: string,
  tenantId: string,
): Promise<{ success: boolean }> {
  const deleted = await repo.deleteSuppression(id, tenantId);
  if (!deleted) {
    throw AppError.notFound('Suppression entry not found');
  }
  return { success: true };
}

// ---------------------------------------------------------------------------
// Bounce & Complaint Webhooks (AWS SES / SMTP Provider)
// ---------------------------------------------------------------------------

/**
 * Verifies bounce webhook auth.
 * @param payload - Input parameter.
 * @param headers - Input parameter.
 */
export async function verifyBounceWebhookAuth(
  payload: BounceWebhookDto,
  headers?: IncomingHttpHeaders,
): Promise<string | undefined> {
  if (payload.Type && !['Notification', 'SubscriptionConfirmation'].includes(payload.Type)) {
    throw AppError.badRequest('Unsupported SNS message type');
  }
  const authorization = headers?.authorization;
  const secretHeader =
    headers?.['x-webhook-secret'] ??
    headers?.['x-bounce-secret'] ??
    (typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : undefined);
  if (secretHeader !== undefined) {
    if (
      typeof secretHeader === 'string' &&
      env.EMAIL_BOUNCE_WEBHOOK_SECRET &&
      safeEqual(secretHeader, env.EMAIL_BOUNCE_WEBHOOK_SECRET)
    )
      return;
    throw AppError.forbidden('Invalid webhook secret');
  }
  if (!payload.Type) throw AppError.unauthorized('Valid signature or shared secret required');
  const replayKey = await verifySnsMessage(payload, env.SES_NOTIFICATION_TOPIC_ARN);
  await claimSnsMessage(replayKey, redis);
  return replayKey;
}

/**
 * Handles bounce webhook.
 * @param payload - Input parameter.
 * @param headers - Input parameter.
 */
export async function handleBounceWebhook(
  payload: BounceWebhookDto,
  headers?: IncomingHttpHeaders,
): Promise<{ processed: number }> {
  const replayKey = await verifyBounceWebhookAuth(payload, headers);
  try {
    return await processBounceWebhook(payload);
  } catch (error) {
    // A transient processing failure must remain retryable by SNS.
    if (replayKey) await redis.del(replayKey);
    throw error;
  }
}

async function processBounceWebhook(payload: BounceWebhookDto): Promise<{ processed: number }> {
  if (payload.Type === 'SubscriptionConfirmation') {
    // Confirmation is an operator action; never request the untrusted SubscribeURL.
    logger.info({ topicArn: payload.TopicArn }, 'SNS subscription requires manual confirmation');
    return { processed: 0 };
  }
  let raw: unknown = payload;
  if (payload.Type === 'Notification') {
    try {
      raw = JSON.parse(payload.Message ?? '');
    } catch {
      throw AppError.badRequest('Invalid SNS notification JSON');
    }
  }
  const parsed = sesFeedbackDto.safeParse(raw);
  if (!parsed.success) throw AppError.badRequest('Invalid email feedback payload');
  const body = parsed.data;
  const notificationType = body.notificationType ?? body.eventType;
  const providerMessageId = body.mail?.messageId ?? body.providerMessageId;
  if (!providerMessageId) return { processed: 0 };
  const recipients =
    notificationType === 'Bounce'
      ? body.bounce?.bouncedRecipients?.map((recipient) => ({
          email: recipient.emailAddress,
          reason: 'BOUNCE' as const,
          details: recipient.diagnosticCode ?? 'SES Bounce reported',
        }))
      : notificationType === 'Complaint'
        ? body.complaint?.complainedRecipients?.map((recipient) => ({
            email: recipient.emailAddress,
            reason: 'COMPLAINT' as const,
            details: 'SES Recipient Complaint',
          }))
        : body.email
          ? [
              {
                email: body.email,
                reason:
                  body.reason === 'COMPLAINT' || body.reason === 'UNSUBSCRIBE'
                    ? body.reason
                    : ('BOUNCE' as const),
                details: body.details ?? 'Webhook bounce notification',
              },
            ]
          : [];
  let processed = 0;
  for (const recipient of recipients ?? []) {
    const cleanEmail = recipient.email.toLowerCase().trim();
    // A recipient alone is not an identity: different tenants may email the same person.
    // Ambiguous legacy/provider IDs fail closed instead of choosing an arbitrary tenant.
    const matches = await tenantDb()
      .select({ tenantId: emailMessages.tenantId, id: emailMessages.id })
      .from(emailMessages)
      .where(
        and(
          eq(emailMessages.providerMessageId, providerMessageId),
          eq(emailMessages.to, cleanEmail),
        ),
      )
      .limit(2);
    if (matches.length !== 1 || !matches[0]) continue;
    const message = matches[0];
    await repo.updateEmailMessageStatus(
      message.id,
      recipient.reason === 'COMPLAINT' ? 'COMPLAINED' : 'BOUNCED',
      { lastError: recipient.details },
    );
    await repo.createSuppression({
      tenantId: message.tenantId,
      email: cleanEmail,
      reason: recipient.reason,
      details: recipient.details,
    });
    processed++;
  }
  return { processed };
}
