import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  emailMessages,
  emailTemplates,
  emailTemplateVersions,
  platformEmailMessages,
  platformEmailTemplates,
  platformEmailTemplateVersions,
  tenants,
  type EmailMessage,
  type EmailTemplate,
  type PlatformEmailMessage,
  type PlatformEmailTemplate,
  type PlatformEmailTemplateVersion,
} from '@/db/schema/index';
import { primaryDbHandle } from '@/db/tenancy/context';
import { withPlatformTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { sendEmail } from '@/lib/mailer';
import { escapeLike, generateSlug } from '@/lib/utils';

import {
  listDeliveryLogsQueryDto,
  listEmailTemplatesQueryDto,
  type CreateEmailTemplateInput,
  type TestSendEmailTemplateDto,
  type UpdateEmailTemplateDto,
} from './email-templates.dto';
import { extractVariables, renderVariables, sanitizeHtmlContent } from './email-templates.service';

export const platformListEmailTemplatesQueryDto = listEmailTemplatesQueryDto.extend({
  tenantId: z.string().uuid().optional(),
});
export type PlatformListEmailTemplatesQueryDto = z.infer<typeof platformListEmailTemplatesQueryDto>;

export const platformListDeliveryLogsQueryDto = listDeliveryLogsQueryDto.extend({
  tenantId: z.string().uuid().optional(),
});
export type PlatformListDeliveryLogsQueryDto = z.infer<typeof platformListDeliveryLogsQueryDto>;

export const tenantScopedTemplateParamsDto = z.object({
  tenantId: z.string().uuid(),
  id: z.string().uuid(),
});

export const tenantIdOnlyParamsDto = z.object({
  tenantId: z.string().uuid(),
});

// ---------------------------------------------------------------------------
// Platform-Owned Email Templates
// ---------------------------------------------------------------------------

/** Lists platform-owned global email templates. */
export async function listPlatformTemplates(query: PlatformListEmailTemplatesQueryDto): Promise<{
  templates: PlatformEmailTemplate[];
  total: number;
  page: number;
  limit: number;
}> {
  const db = primaryDbHandle();
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (query.category) conditions.push(eq(platformEmailTemplates.category, query.category));
  if (query.status) conditions.push(eq(platformEmailTemplates.status, query.status));
  if (query.locale) conditions.push(eq(platformEmailTemplates.locale, query.locale));
  if (query.search) {
    const pattern = `%${escapeLike(query.search)}%`;
    conditions.push(
      or(
        ilike(platformEmailTemplates.name, pattern),
        ilike(platformEmailTemplates.subject, pattern),
        ilike(platformEmailTemplates.slug, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const [templates, countRows] = await Promise.all([
    db
      .select()
      .from(platformEmailTemplates)
      .where(whereClause)
      .orderBy(desc(platformEmailTemplates.updatedAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformEmailTemplates)
      .where(whereClause),
  ]);

  return {
    templates,
    total: countRows[0]?.count ?? 0,
    page,
    limit,
  };
}

/** Gets a platform-owned email template by ID. */
export async function getPlatformTemplate(id: string): Promise<PlatformEmailTemplate> {
  const db = primaryDbHandle();
  const [row] = await db
    .select()
    .from(platformEmailTemplates)
    .where(eq(platformEmailTemplates.id, id))
    .limit(1);
  if (!row) throw AppError.notFound('Platform email template not found');
  return row;
}

/** Creates a platform-owned email template and initial version. */
export async function createPlatformTemplate(
  staffId: string,
  input: CreateEmailTemplateInput,
): Promise<PlatformEmailTemplate> {
  const db = primaryDbHandle();
  const slug = input.slug?.trim() || generateSlug(input.name);
  const locale = input.locale ?? 'en';

  const [existing] = await db
    .select({ id: platformEmailTemplates.id })
    .from(platformEmailTemplates)
    .where(and(eq(platformEmailTemplates.slug, slug), eq(platformEmailTemplates.locale, locale)))
    .limit(1);
  if (existing) {
    throw AppError.conflict(`Template with slug "${slug}" already exists for locale "${locale}"`);
  }

  const sanitizedHtml = sanitizeHtmlContent(input.htmlContent);
  const extracted = extractVariables(sanitizedHtml, input.subject);
  const variables = Array.from(new Set([...(input.variables ?? []), ...extracted]));
  const status = input.status ?? 'DRAFT';

  const [created] = await db
    .insert(platformEmailTemplates)
    .values({
      name: input.name,
      slug,
      subject: input.subject,
      category: input.category ?? 'CUSTOM',
      status,
      locale,
      currentVersion: 1,
      lastPublishedAt: status === 'PUBLISHED' ? new Date() : null,
      description: input.description ?? null,
      senderName: input.senderName ?? null,
      fromEmail: input.fromEmail || null,
      replyTo: input.replyTo || null,
      htmlContent: sanitizedHtml,
      designJson: input.designJson ?? null,
      variables,
      createdById: staffId,
      updatedById: staffId,
    })
    .returning();
  if (!created) throw AppError.internal('Failed to create platform email template');

  await db.insert(platformEmailTemplateVersions).values({
    templateId: created.id,
    versionNumber: 1,
    subject: created.subject,
    htmlContent: created.htmlContent,
    designJson: created.designJson,
    variables: created.variables,
    changelog: 'Initial version',
    createdById: staffId,
  });

  return created;
}

/** Updates a platform-owned email template and records a new version when content changes. */
export async function updatePlatformTemplate(
  id: string,
  staffId: string,
  input: UpdateEmailTemplateDto,
): Promise<PlatformEmailTemplate> {
  const db = primaryDbHandle();
  const existing = await getPlatformTemplate(id);

  const sanitizedHtml =
    input.htmlContent !== undefined ? sanitizeHtmlContent(input.htmlContent) : existing.htmlContent;
  const nextSubject = input.subject ?? existing.subject;
  const contentChanged =
    sanitizedHtml !== existing.htmlContent ||
    nextSubject !== existing.subject ||
    input.designJson !== undefined;

  const extracted = extractVariables(sanitizedHtml, nextSubject);
  const nextVariables =
    input.variables !== undefined
      ? Array.from(new Set([...input.variables, ...extracted]))
      : contentChanged
        ? Array.from(new Set([...(existing.variables ?? []), ...extracted]))
        : existing.variables;

  const nextVersion = contentChanged ? existing.currentVersion + 1 : existing.currentVersion;
  const nextStatus = input.status ?? existing.status;

  const updatePayload: Partial<typeof platformEmailTemplates.$inferInsert> = {
    currentVersion: nextVersion,
    variables: nextVariables,
    updatedById: staffId,
    lastPublishedAt:
      nextStatus === 'PUBLISHED' && existing.status !== 'PUBLISHED'
        ? new Date()
        : existing.lastPublishedAt,
  };
  if (input.name !== undefined) updatePayload.name = input.name;
  if (input.slug !== undefined) updatePayload.slug = input.slug;
  if (input.locale !== undefined) updatePayload.locale = input.locale;
  if (input.subject !== undefined) updatePayload.subject = input.subject;
  if (input.category !== undefined) updatePayload.category = input.category;
  if (input.status !== undefined) updatePayload.status = input.status;
  if (input.description !== undefined) updatePayload.description = input.description;
  if (input.senderName !== undefined) updatePayload.senderName = input.senderName;
  if (input.fromEmail !== undefined) {
    updatePayload.fromEmail = input.fromEmail === '' ? null : input.fromEmail;
  }
  if (input.replyTo !== undefined) {
    updatePayload.replyTo = input.replyTo === '' ? null : input.replyTo;
  }
  if (input.htmlContent !== undefined) updatePayload.htmlContent = sanitizedHtml;
  if (input.designJson !== undefined) updatePayload.designJson = input.designJson;

  const [updated] = await db
    .update(platformEmailTemplates)
    .set(updatePayload)
    .where(eq(platformEmailTemplates.id, id))
    .returning();
  if (!updated) throw AppError.internal('Failed to update platform email template');

  if (contentChanged) {
    await db.insert(platformEmailTemplateVersions).values({
      templateId: updated.id,
      versionNumber: nextVersion,
      subject: updated.subject,
      htmlContent: updated.htmlContent,
      designJson: updated.designJson,
      variables: updated.variables,
      changelog: `Updated to version ${nextVersion}`,
      createdById: staffId,
    });
  }

  return updated;
}

/** Deletes a platform-owned email template. */
export async function deletePlatformTemplate(id: string): Promise<{ success: boolean }> {
  const db = primaryDbHandle();
  const [deleted] = await db
    .delete(platformEmailTemplates)
    .where(eq(platformEmailTemplates.id, id))
    .returning({ id: platformEmailTemplates.id });
  if (!deleted) throw AppError.notFound('Platform email template not found');
  return { success: true };
}

/** Lists version history for a platform email template. */
export async function listPlatformTemplateVersions(
  templateId: string,
): Promise<PlatformEmailTemplateVersion[]> {
  await getPlatformTemplate(templateId);
  const db = primaryDbHandle();
  return db
    .select()
    .from(platformEmailTemplateVersions)
    .where(eq(platformEmailTemplateVersions.templateId, templateId))
    .orderBy(desc(platformEmailTemplateVersions.versionNumber));
}

/** Rolls back a platform email template to a previous version. */
export async function rollbackPlatformTemplateVersion(
  templateId: string,
  versionNumber: number,
  staffId: string,
): Promise<PlatformEmailTemplate> {
  const db = primaryDbHandle();
  const existing = await getPlatformTemplate(templateId);
  const [targetVersion] = await db
    .select()
    .from(platformEmailTemplateVersions)
    .where(
      and(
        eq(platformEmailTemplateVersions.templateId, templateId),
        eq(platformEmailTemplateVersions.versionNumber, versionNumber),
      ),
    )
    .limit(1);

  if (!targetVersion) {
    throw AppError.notFound(`Version ${versionNumber} not found`);
  }

  const nextVersion = existing.currentVersion + 1;
  const [updated] = await db
    .update(platformEmailTemplates)
    .set({
      subject: targetVersion.subject,
      htmlContent: targetVersion.htmlContent,
      designJson: targetVersion.designJson,
      variables: targetVersion.variables,
      currentVersion: nextVersion,
      updatedById: staffId,
    })
    .where(eq(platformEmailTemplates.id, templateId))
    .returning();
  if (!updated) throw AppError.internal('Failed to rollback platform email template');

  await db.insert(platformEmailTemplateVersions).values({
    templateId,
    versionNumber: nextVersion,
    subject: targetVersion.subject,
    htmlContent: targetVersion.htmlContent,
    designJson: targetVersion.designJson,
    variables: targetVersion.variables,
    changelog: `Rolled back to version ${versionNumber}`,
    createdById: staffId,
  });

  return updated;
}

/** Sends a test email for a platform email template and logs delivery. */
export async function testSendPlatformTemplate(
  id: string,
  staffId: string,
  dto: TestSendEmailTemplateDto,
): Promise<{ sent: boolean; messageId: string }> {
  const db = primaryDbHandle();
  const template = await getPlatformTemplate(id);
  const renderedSubject = `[TEST] ${renderVariables(template.subject, dto.variables ?? {})}`;
  const renderedHtml = renderVariables(template.htmlContent, dto.variables ?? {});
  const fromEmail = template.fromEmail || undefined;

  const [logRow] = await db
    .insert(platformEmailMessages)
    .values({
      templateId: template.id,
      toEmail: dto.to,
      fromEmail: fromEmail ?? null,
      subject: renderedSubject,
      status: 'QUEUED',
      sentById: staffId,
    })
    .returning();
  if (!logRow) throw AppError.internal('Failed to log test email');

  try {
    await sendEmail({
      to: dto.to,
      subject: renderedSubject,
      html: renderedHtml,
      fromEmail,
      replyTo: template.replyTo || undefined,
    });
    await db
      .update(platformEmailMessages)
      .set({ status: 'SENT', sentAt: new Date() })
      .where(eq(platformEmailMessages.id, logRow.id));
    return { sent: true, messageId: logRow.id };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Failed to send test email';
    await db
      .update(platformEmailMessages)
      .set({ status: 'FAILED', errorMessage })
      .where(eq(platformEmailMessages.id, logRow.id));
    throw err;
  }
}

/** Lists delivery logs for platform-owned email templates. */
export async function listPlatformDeliveryLogs(query: PlatformListDeliveryLogsQueryDto): Promise<{
  logs: PlatformEmailMessage[];
  total: number;
  page: number;
  limit: number;
}> {
  const db = primaryDbHandle();
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (query.status) conditions.push(eq(platformEmailMessages.status, query.status));
  if (query.to) conditions.push(ilike(platformEmailMessages.toEmail, `%${escapeLike(query.to)}%`));
  if (query.search) {
    const pattern = `%${escapeLike(query.search)}%`;
    conditions.push(
      or(
        ilike(platformEmailMessages.toEmail, pattern),
        ilike(platformEmailMessages.subject, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const [logs, countRows] = await Promise.all([
    db
      .select()
      .from(platformEmailMessages)
      .where(whereClause)
      .orderBy(desc(platformEmailMessages.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformEmailMessages)
      .where(whereClause),
  ]);

  return {
    logs,
    total: countRows[0]?.count ?? 0,
    page,
    limit,
  };
}

// ---------------------------------------------------------------------------
// Cross-Tenant Email Templates Oversight & Management
// ---------------------------------------------------------------------------

export interface TenantEmailTemplateWithOrg extends EmailTemplate {
  tenantName: string | null;
  tenantSlug: string | null;
}

export interface TenantEmailMessageWithOrg extends EmailMessage {
  tenantName: string | null;
  tenantSlug: string | null;
}

/** Lists email templates across all tenants (or filtered to a specific tenant). */
export async function listCrossTenantTemplates(query: PlatformListEmailTemplatesQueryDto): Promise<{
  templates: TenantEmailTemplateWithOrg[];
  total: number;
  page: number;
  limit: number;
}> {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(emailTemplates.tenantId, query.tenantId));
    if (query.category) conditions.push(eq(emailTemplates.category, query.category));
    if (query.status) conditions.push(eq(emailTemplates.status, query.status));
    if (query.locale) conditions.push(eq(emailTemplates.locale, query.locale));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      conditions.push(
        or(
          ilike(emailTemplates.name, pattern),
          ilike(emailTemplates.subject, pattern),
          ilike(emailTemplates.slug, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, countRows] = await Promise.all([
      tx
        .select({
          template: emailTemplates,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
        })
        .from(emailTemplates)
        .leftJoin(tenants, eq(emailTemplates.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(emailTemplates.updatedAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(emailTemplates)
        .where(whereClause),
    ]);

    return {
      templates: rows.map((r) => ({
        ...r.template,
        tenantName: r.tenantName,
        tenantSlug: r.tenantSlug,
      })),
      total: countRows[0]?.count ?? 0,
      page,
      limit,
    };
  });
}

/** Creates an email template inside a specific tenant on behalf of platform staff. */
export async function createCrossTenantTemplate(
  tenantId: string,
  input: CreateEmailTemplateInput,
): Promise<EmailTemplate> {
  return withPlatformTransaction(async (tx) => {
    const [tenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    if (!tenant) throw AppError.notFound('Tenant not found');

    const slug = input.slug?.trim() || generateSlug(input.name);
    const locale = input.locale ?? 'en';
    const [dup] = await tx
      .select({ id: emailTemplates.id })
      .from(emailTemplates)
      .where(
        and(
          eq(emailTemplates.tenantId, tenantId),
          eq(emailTemplates.slug, slug),
          eq(emailTemplates.locale, locale),
        ),
      )
      .limit(1);
    if (dup) {
      throw AppError.conflict(`Template with slug "${slug}" already exists for locale "${locale}"`);
    }

    const sanitizedHtml = sanitizeHtmlContent(input.htmlContent);
    const extracted = extractVariables(sanitizedHtml, input.subject);
    const variables = Array.from(new Set([...(input.variables ?? []), ...extracted]));
    const status = input.status ?? 'DRAFT';

    const [created] = await tx
      .insert(emailTemplates)
      .values({
        tenantId,
        name: input.name,
        slug,
        subject: input.subject,
        category: input.category ?? 'CUSTOM',
        status,
        locale,
        currentVersion: 1,
        lastPublishedAt: status === 'PUBLISHED' ? new Date() : null,
        description: input.description ?? null,
        senderName: input.senderName ?? null,
        fromEmail: input.fromEmail || null,
        replyTo: input.replyTo || null,
        htmlContent: sanitizedHtml,
        designJson: input.designJson ?? null,
        variables,
      })
      .returning();
    if (!created) throw AppError.internal('Failed to create tenant email template');

    await tx.insert(emailTemplateVersions).values({
      tenantId,
      templateId: created.id,
      version: 1,
      subject: created.subject,
      htmlContent: created.htmlContent,
      designJson: created.designJson,
      variables: created.variables,
    });

    return created;
  });
}

/** Updates a tenant's email template via platform oversight. */
export async function updateCrossTenantTemplate(
  tenantId: string,
  id: string,
  input: UpdateEmailTemplateDto,
): Promise<EmailTemplate> {
  return withPlatformTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(emailTemplates)
      .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.id, id)))
      .limit(1);
    if (!existing) throw AppError.notFound('Tenant email template not found');

    const sanitizedHtml =
      input.htmlContent !== undefined
        ? sanitizeHtmlContent(input.htmlContent)
        : existing.htmlContent;
    const nextSubject = input.subject ?? existing.subject;
    const contentChanged =
      sanitizedHtml !== existing.htmlContent ||
      nextSubject !== existing.subject ||
      input.designJson !== undefined;
    const extracted = extractVariables(sanitizedHtml, nextSubject);
    const nextVariables =
      input.variables !== undefined
        ? Array.from(new Set([...input.variables, ...extracted]))
        : contentChanged
          ? Array.from(new Set([...(existing.variables ?? []), ...extracted]))
          : existing.variables;
    const nextVersion = contentChanged ? existing.currentVersion + 1 : existing.currentVersion;
    const nextStatus = input.status ?? existing.status;

    const payload: Partial<typeof emailTemplates.$inferInsert> = {
      currentVersion: nextVersion,
      variables: nextVariables,
      lastPublishedAt:
        nextStatus === 'PUBLISHED' && existing.status !== 'PUBLISHED'
          ? new Date()
          : existing.lastPublishedAt,
    };
    if (input.name !== undefined) payload.name = input.name;
    if (input.slug !== undefined) payload.slug = input.slug;
    if (input.locale !== undefined) payload.locale = input.locale;
    if (input.subject !== undefined) payload.subject = input.subject;
    if (input.category !== undefined) payload.category = input.category;
    if (input.status !== undefined) payload.status = input.status;
    if (input.description !== undefined) payload.description = input.description;
    if (input.senderName !== undefined) payload.senderName = input.senderName;
    if (input.fromEmail !== undefined) {
      payload.fromEmail = input.fromEmail === '' ? null : input.fromEmail;
    }
    if (input.replyTo !== undefined) {
      payload.replyTo = input.replyTo === '' ? null : input.replyTo;
    }
    if (input.htmlContent !== undefined) payload.htmlContent = sanitizedHtml;
    if (input.designJson !== undefined) payload.designJson = input.designJson;

    const [updated] = await tx
      .update(emailTemplates)
      .set(payload)
      .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.id, id)))
      .returning();
    if (!updated) throw AppError.internal('Failed to update tenant email template');

    if (contentChanged) {
      await tx.insert(emailTemplateVersions).values({
        tenantId,
        templateId: updated.id,
        version: nextVersion,
        subject: updated.subject,
        htmlContent: updated.htmlContent,
        designJson: updated.designJson,
        variables: updated.variables,
      });
    }

    return updated;
  });
}

/** Deletes a tenant's email template via platform oversight. */
export async function deleteCrossTenantTemplate(
  tenantId: string,
  id: string,
): Promise<{ success: boolean }> {
  return withPlatformTransaction(async (tx) => {
    const [deleted] = await tx
      .delete(emailTemplates)
      .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.id, id)))
      .returning({ id: emailTemplates.id });
    if (!deleted) throw AppError.notFound('Tenant email template not found');
    return { success: true };
  });
}

/** Sends a test email for a tenant's template via platform oversight. */
export async function testSendCrossTenantTemplate(
  tenantId: string,
  id: string,
  dto: TestSendEmailTemplateDto,
): Promise<{ sent: boolean; messageId: string }> {
  return withPlatformTransaction(async (tx) => {
    const [template] = await tx
      .select()
      .from(emailTemplates)
      .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.id, id)))
      .limit(1);
    if (!template) throw AppError.notFound('Tenant email template not found');

    const renderedSubject = `[TEST] ${renderVariables(template.subject, dto.variables ?? {})}`;
    const renderedHtml = renderVariables(template.htmlContent, dto.variables ?? {});
    const fromEmail = template.fromEmail || undefined;

    const [logRow] = await tx
      .insert(emailMessages)
      .values({
        tenantId,
        templateId: template.id,
        templateSlug: template.slug,
        to: dto.to,
        subject: renderedSubject,
        status: 'QUEUED',
      })
      .returning();
    if (!logRow) throw AppError.internal('Failed to log test email');

    try {
      await sendEmail({
        to: dto.to,
        subject: renderedSubject,
        html: renderedHtml,
        fromEmail,
        replyTo: template.replyTo || undefined,
      });
      await tx
        .update(emailMessages)
        .set({ status: 'SENT', sentAt: new Date() })
        .where(eq(emailMessages.id, logRow.id));
      return { sent: true, messageId: logRow.id };
    } catch (err) {
      const lastError = err instanceof Error ? err.message : 'Failed to send test email';
      await tx
        .update(emailMessages)
        .set({ status: 'FAILED', lastError })
        .where(eq(emailMessages.id, logRow.id));
      throw err;
    }
  });
}

/** Lists email delivery logs across all tenants (or filtered to one tenant). */
export async function listCrossTenantDeliveryLogs(
  query: PlatformListDeliveryLogsQueryDto,
): Promise<{
  logs: TenantEmailMessageWithOrg[];
  total: number;
  page: number;
  limit: number;
}> {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(emailMessages.tenantId, query.tenantId));
    if (query.status) conditions.push(eq(emailMessages.status, query.status));
    if (query.to) conditions.push(ilike(emailMessages.to, `%${escapeLike(query.to)}%`));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      conditions.push(or(ilike(emailMessages.to, pattern), ilike(emailMessages.subject, pattern))!);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, countRows] = await Promise.all([
      tx
        .select({
          message: emailMessages,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
        })
        .from(emailMessages)
        .leftJoin(tenants, eq(emailMessages.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(emailMessages.createdAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(emailMessages)
        .where(whereClause),
    ]);

    return {
      logs: rows.map((r) => ({
        ...r.message,
        tenantName: r.tenantName,
        tenantSlug: r.tenantSlug,
      })),
      total: countRows[0]?.count ?? 0,
      page,
      limit,
    };
  });
}
