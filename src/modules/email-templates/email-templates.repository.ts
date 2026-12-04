import { and, desc, eq, getTableColumns, ilike, or, sql } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  emailMessages,
  emailSuppressions,
  emailTemplates,
  emailTemplateVersions,
  type EmailMessage,
  type EmailSuppression,
  type EmailTemplate,
  type EmailTemplateVersion,
  type NewEmailMessage,
  type NewEmailSuppression,
  type NewEmailTemplate,
  type NewEmailTemplateVersion,
} from '@/db/schema/index';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { assertTenantScope, tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import { mergeDefined } from '@/lib/merge-defined';
import { escapeLike } from '@/lib/utils';
import { enforceProposedResource, resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import { suppressionActionColumns, templateActionColumns } from './email-templates.policy';

export interface FindEmailTemplatesOptions {
  page?: number;
  limit?: number;
  search?: string;
  category?: 'MARKETING' | 'TRANSACTIONAL' | 'NOTIFICATION' | 'CUSTOM';
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  locale?: string;
}

/**
 * Finds templates by tenant.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 * @param executor - Input parameter.
 */
export async function findTemplatesByTenant(
  tenantId: string,
  options: FindEmailTemplatesOptions = {},
  executor: DbExecutor = tenantDb(),
): Promise<{ templates: EmailTemplate[]; total: number; page: number; limit: number }> {
  assertTenantScope(tenantId);
  const page = options.page ?? 1;
  const limit = options.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [eq(emailTemplates.tenantId, tenantId)];
  const scope = await resourcePolicyWhere(
    tenantId,
    'email-templates',
    getTableColumns(emailTemplates),
  );
  if (scope) conditions.push(scope);

  if (options.category) {
    conditions.push(eq(emailTemplates.category, options.category));
  }

  if (options.status) {
    conditions.push(eq(emailTemplates.status, options.status));
  }

  if (options.locale) {
    conditions.push(eq(emailTemplates.locale, options.locale));
  }

  if (options.search) {
    const searchPattern = `%${escapeLike(options.search)}%`;
    conditions.push(
      or(
        ilike(emailTemplates.name, searchPattern),
        ilike(emailTemplates.subject, searchPattern),
        ilike(emailTemplates.slug, searchPattern),
      )!,
    );
  }

  const whereClause = and(...conditions);

  const [templates, countResult] = await Promise.all([
    executor
      .select({ ...getTableColumns(emailTemplates), ...(await templateActionColumns(tenantId)) })
      .from(emailTemplates)
      .where(whereClause)
      .orderBy(desc(emailTemplates.createdAt))
      .limit(limit)
      .offset(offset),
    executor
      .select({ count: sql<number>`count(*)::int` })
      .from(emailTemplates)
      .where(whereClause),
  ]);

  const total = countResult[0]?.count ?? 0;
  return { templates, total, page, limit };
}

/**
 * Finds template by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findTemplateById(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<EmailTemplate | undefined> {
  assertTenantScope(tenantId);
  const [template] = await executor
    .select({ ...getTableColumns(emailTemplates), ...(await templateActionColumns(tenantId)) })
    .from(emailTemplates)
    .where(
      and(
        eq(emailTemplates.id, id),
        eq(emailTemplates.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
      ),
    )
    .limit(1);
  return template;
}

/**
 * Finds template by slug.
 * @param slug - Input parameter.
 * @param tenantId - Input parameter.
 * @param locale - Input parameter.
 * @param executor - Input parameter.
 */
export async function findTemplateBySlug(
  slug: string,
  tenantId: string,
  locale = 'en',
  executor: DbExecutor = tenantDb(),
): Promise<EmailTemplate | undefined> {
  assertTenantScope(tenantId);
  const [template] = await executor
    .select()
    .from(emailTemplates)
    .where(
      and(
        eq(emailTemplates.slug, slug),
        eq(emailTemplates.locale, locale),
        eq(emailTemplates.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
      ),
    )
    .limit(1);
  return template;
}

/**
 * Creates template.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createTemplate(
  data: NewEmailTemplate,
  executor: DbExecutor = tenantDb(),
): Promise<EmailTemplate> {
  assertTenantScope(data.tenantId);
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdById, executor);
  const defaults = await memberOrgDefaults(data.tenantId, data.createdById ?? undefined, executor);
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, executor);
  await enforceProposedResource('email-templates', { ...data, ...scope, createdByMemberId });
  const [created] = await executor
    .insert(emailTemplates)
    .values({ ...data, ...scope, createdByMemberId, updatedByMemberId: createdByMemberId })
    .returning();
  return created!;
}

/**
 * Updates template.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function updateTemplate(
  id: string,
  tenantId: string,
  data: Partial<NewEmailTemplate>,
  executor: DbExecutor = tenantDb(),
  actorUserId?: string,
): Promise<EmailTemplate | undefined> {
  assertTenantScope(tenantId);
  const existing = await findTemplateById(id, tenantId, executor);
  if (!existing) return undefined;
  await validateOrgScope(
    tenantId,
    { departmentId: data.departmentId, shiftId: data.shiftId },
    executor,
  );
  await enforceProposedResource('email-templates', {
    ...mergeDefined(existing, data),
    tenantId,
    id,
    createdByMemberId: existing.createdByMemberId,
  });
  const updatedByMemberId =
    actorUserId === undefined
      ? undefined
      : await resolveActorMemberId(tenantId, actorUserId, executor);
  const [updated] = await executor
    .update(emailTemplates)
    .set({
      ...data,
      id: undefined,
      tenantId: undefined,
      createdById: undefined,
      createdByMemberId: undefined,
      updatedByMemberId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(emailTemplates.id, id),
        eq(emailTemplates.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
      ),
    )
    .returning();
  return updated;
}

/**
 * Deletes template.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteTemplate(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<boolean> {
  assertTenantScope(tenantId);
  const result = await executor
    .delete(emailTemplates)
    .where(
      and(
        eq(emailTemplates.id, id),
        eq(emailTemplates.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
      ),
    )
    .returning({ id: emailTemplates.id });
  return result.length > 0;
}

// ---------------------------------------------------------------------------
// Template Versions
// ---------------------------------------------------------------------------

/**
 * Creates template version.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createTemplateVersion(
  data: NewEmailTemplateVersion,
  executor: DbExecutor = tenantDb(),
): Promise<EmailTemplateVersion> {
  assertTenantScope(data.tenantId);
  if (!(await findTemplateById(data.templateId, data.tenantId, executor)))
    throw AppError.notFound('Email template not found');
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdById, executor);
  const [created] = await executor
    .insert(emailTemplateVersions)
    .values({ ...data, createdByMemberId })
    .returning();
  return created!;
}

/**
 * Finds template versions.
 * @param templateId - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findTemplateVersions(
  templateId: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<EmailTemplateVersion[]> {
  assertTenantScope(tenantId);
  return executor
    .select(getTableColumns(emailTemplateVersions))
    .from(emailTemplateVersions)
    .innerJoin(
      emailTemplates,
      and(
        eq(emailTemplates.id, emailTemplateVersions.templateId),
        eq(emailTemplates.tenantId, emailTemplateVersions.tenantId),
      ),
    )
    .where(
      and(
        eq(emailTemplateVersions.templateId, templateId),
        eq(emailTemplateVersions.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
      ),
    )
    .orderBy(desc(emailTemplateVersions.version));
}

/**
 * Finds template version by number.
 * @param templateId - Input parameter.
 * @param versionNumber - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findTemplateVersionByNumber(
  templateId: string,
  versionNumber: number,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<EmailTemplateVersion | undefined> {
  assertTenantScope(tenantId);
  const [version] = await executor
    .select(getTableColumns(emailTemplateVersions))
    .from(emailTemplateVersions)
    .innerJoin(
      emailTemplates,
      and(
        eq(emailTemplates.id, emailTemplateVersions.templateId),
        eq(emailTemplates.tenantId, emailTemplateVersions.tenantId),
      ),
    )
    .where(
      and(
        eq(emailTemplateVersions.templateId, templateId),
        eq(emailTemplateVersions.version, versionNumber),
        eq(emailTemplateVersions.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
      ),
    )
    .limit(1);
  return version;
}

// ---------------------------------------------------------------------------
// Email Delivery Messages
// ---------------------------------------------------------------------------

export interface FindEmailMessagesOptions {
  page?: number;
  limit?: number;
  status?: string;
  to?: string;
  search?: string;
}

/**
 * Records email message.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function recordEmailMessage(
  data: NewEmailMessage,
  executor: DbExecutor = tenantDb(),
): Promise<EmailMessage> {
  assertTenantScope(data.tenantId);
  const [message] = await executor.insert(emailMessages).values(data).returning();
  return message!;
}

/**
 * Updates email message status.
 * @param id - Input parameter.
 * @param status - Input parameter.
 * @param meta - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateEmailMessageStatus(
  id: string,
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'BOUNCED' | 'COMPLAINED' | 'FAILED',
  meta: {
    providerMessageId?: string;
    lastError?: string;
    sentAt?: Date;
    deliveredAt?: Date;
    openedAt?: Date;
  } = {},
  executor: DbExecutor = tenantDb(),
): Promise<EmailMessage | undefined> {
  const [updated] = await executor
    .update(emailMessages)
    .set({
      status,
      ...(meta.providerMessageId ? { providerMessageId: meta.providerMessageId } : {}),
      ...(meta.lastError !== undefined ? { lastError: meta.lastError } : {}),
      ...(meta.sentAt ? { sentAt: meta.sentAt } : {}),
      ...(meta.deliveredAt ? { deliveredAt: meta.deliveredAt } : {}),
      ...(meta.openedAt ? { openedAt: meta.openedAt } : {}),
    })
    .where(eq(emailMessages.id, id))
    .returning();
  return updated;
}

async function emailDeliveryScopeConditions(tenantId: string) {
  const conditions = [];
  const logScope = await resourcePolicyWhere(
    tenantId,
    'email-delivery-logs',
    getTableColumns(emailMessages),
  );
  if (logScope) conditions.push(logScope);

  const templateScope = await resourcePolicyWhere(
    tenantId,
    'email-templates',
    getTableColumns(emailTemplates),
    'read',
  );
  if (templateScope) {
    conditions.push(
      sql`(${emailMessages.templateId} IS NULL OR EXISTS (SELECT 1 FROM ${emailTemplates} WHERE ${emailTemplates.tenantId} = ${emailMessages.tenantId} AND ${emailTemplates.id} = ${emailMessages.templateId} AND ${templateScope}))`,
    );
  }
  return conditions;
}

/**
 * Finds email messages by tenant.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 * @param executor - Input parameter.
 */
export async function findEmailMessagesByTenant(
  tenantId: string,
  options: FindEmailMessagesOptions = {},
  executor: DbExecutor = tenantDb(),
): Promise<{ messages: EmailMessage[]; total: number; page: number; limit: number }> {
  assertTenantScope(tenantId);
  const page = options.page ?? 1;
  const limit = options.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [
    eq(emailMessages.tenantId, tenantId),
    ...(await emailDeliveryScopeConditions(tenantId)),
  ];

  if (options.status) {
    conditions.push(eq(emailMessages.status, options.status as EmailMessage['status']));
  }

  if (options.to) {
    conditions.push(eq(emailMessages.to, options.to.toLowerCase().trim()));
  }

  if (options.search) {
    const searchPattern = `%${escapeLike(options.search)}%`;
    conditions.push(
      or(
        ilike(emailMessages.to, searchPattern),
        ilike(emailMessages.subject, searchPattern),
        ilike(emailMessages.templateSlug, searchPattern),
      )!,
    );
  }

  const whereClause = and(...conditions);

  const [messages, countResult] = await Promise.all([
    executor
      .select()
      .from(emailMessages)
      .where(whereClause)
      .orderBy(desc(emailMessages.createdAt))
      .limit(limit)
      .offset(offset),
    executor
      .select({ count: sql<number>`count(*)::int` })
      .from(emailMessages)
      .where(whereClause),
  ]);

  const total = countResult[0]?.count ?? 0;
  return { messages, total, page, limit };
}

/**
 * Finds email message by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findEmailMessageById(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<EmailMessage | undefined> {
  assertTenantScope(tenantId);
  const [message] = await executor
    .select()
    .from(emailMessages)
    .where(
      and(
        eq(emailMessages.id, id),
        eq(emailMessages.tenantId, tenantId),
        ...(await emailDeliveryScopeConditions(tenantId)),
      ),
    )
    .limit(1);
  return message;
}

// ---------------------------------------------------------------------------
// Email Suppressions
// ---------------------------------------------------------------------------

export interface FindEmailSuppressionsOptions {
  page?: number;
  limit?: number;
  search?: string;
  reason?: 'BOUNCE' | 'COMPLAINT' | 'UNSUBSCRIBE' | 'MANUAL';
}

/**
 * Finds suppression.
 * @param tenantId - Input parameter.
 * @param email - Input parameter.
 * @param executor - Input parameter.
 */
export async function findSuppression(
  tenantId: string,
  email: string,
  executor: DbExecutor = tenantDb(),
): Promise<EmailSuppression | undefined> {
  assertTenantScope(tenantId);
  const [suppression] = await executor
    .select()
    .from(emailSuppressions)
    .where(
      and(
        eq(emailSuppressions.tenantId, tenantId),
        eq(emailSuppressions.email, email.toLowerCase().trim()),
      ),
    )
    .limit(1);
  return suppression;
}

/**
 * Checks whether email suppressed.
 * @param tenantId - Input parameter.
 * @param email - Input parameter.
 * @param executor - Input parameter.
 */
export async function isEmailSuppressed(
  tenantId: string,
  email: string,
  executor: DbExecutor = tenantDb(),
): Promise<boolean> {
  const record = await findSuppression(tenantId, email, executor);
  return !!record;
}

/**
 * Finds suppression by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findSuppressionById(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<EmailSuppression | undefined> {
  assertTenantScope(tenantId);
  const [suppression] = await executor
    .select({
      ...getTableColumns(emailSuppressions),
      ...(await suppressionActionColumns(tenantId)),
    })
    .from(emailSuppressions)
    .where(
      and(
        eq(emailSuppressions.id, id),
        eq(emailSuppressions.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'email-suppressions',
          getTableColumns(emailSuppressions),
        ),
      ),
    )
    .limit(1);
  return suppression;
}

/**
 * Creates suppression.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function createSuppression(
  data: NewEmailSuppression,
  executor: DbExecutor = tenantDb(),
  actorUserId?: string,
): Promise<EmailSuppression> {
  assertTenantScope(data.tenantId);
  const resolvedActorMemberId = actorUserId
    ? await resolveActorMemberId(data.tenantId, actorUserId, executor)
    : (data.createdByMemberId ?? null);
  const defaults = actorUserId
    ? await memberOrgDefaults(data.tenantId, actorUserId, executor)
    : { departmentId: null, shiftId: null };
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, executor);
  await enforceProposedResource('email-suppressions', {
    ...data,
    ...scope,
    createdByMemberId: resolvedActorMemberId,
  });

  const [created] = await executor
    .insert(emailSuppressions)
    .values({
      ...data,
      ...scope,
      email: data.email.toLowerCase().trim(),
      createdByMemberId: resolvedActorMemberId,
      updatedByMemberId: resolvedActorMemberId,
    })
    .onConflictDoUpdate({
      target: [emailSuppressions.tenantId, emailSuppressions.email],
      set: {
        reason: data.reason,
        details: data.details,
        ...(resolvedActorMemberId !== undefined
          ? { updatedByMemberId: resolvedActorMemberId }
          : {}),
        updatedAt: new Date(),
      },
    })
    .returning();
  return created!;
}

/**
 * Deletes suppression.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteSuppression(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<boolean> {
  assertTenantScope(tenantId);
  const result = await executor
    .delete(emailSuppressions)
    .where(
      and(
        eq(emailSuppressions.id, id),
        eq(emailSuppressions.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'email-suppressions',
          getTableColumns(emailSuppressions),
        ),
      ),
    )
    .returning({ id: emailSuppressions.id });
  return result.length > 0;
}

/**
 * Deletes suppression by email.
 * @param tenantId - Input parameter.
 * @param email - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteSuppressionByEmail(
  tenantId: string,
  email: string,
  executor: DbExecutor = tenantDb(),
): Promise<boolean> {
  assertTenantScope(tenantId);
  const result = await executor
    .delete(emailSuppressions)
    .where(
      and(
        eq(emailSuppressions.tenantId, tenantId),
        eq(emailSuppressions.email, email.toLowerCase().trim()),
      ),
    )
    .returning({ id: emailSuppressions.id });
  return result.length > 0;
}

/**
 * Finds suppressions by tenant.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 * @param executor - Input parameter.
 */
export async function findSuppressionsByTenant(
  tenantId: string,
  options: FindEmailSuppressionsOptions = {},
  executor: DbExecutor = tenantDb(),
): Promise<{ suppressions: EmailSuppression[]; total: number; page: number; limit: number }> {
  assertTenantScope(tenantId);
  const page = options.page ?? 1;
  const limit = options.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [eq(emailSuppressions.tenantId, tenantId)];
  const scope = await resourcePolicyWhere(
    tenantId,
    'email-suppressions',
    getTableColumns(emailSuppressions),
  );
  if (scope) conditions.push(scope);

  if (options.reason) {
    conditions.push(eq(emailSuppressions.reason, options.reason));
  }

  if (options.search) {
    conditions.push(ilike(emailSuppressions.email, `%${escapeLike(options.search)}%`));
  }

  const whereClause = and(...conditions);

  const [suppressions, countResult] = await Promise.all([
    executor
      .select({
        ...getTableColumns(emailSuppressions),
        ...(await suppressionActionColumns(tenantId)),
      })
      .from(emailSuppressions)
      .where(whereClause)
      .orderBy(desc(emailSuppressions.createdAt))
      .limit(limit)
      .offset(offset),
    executor
      .select({ count: sql<number>`count(*)::int` })
      .from(emailSuppressions)
      .where(whereClause),
  ]);

  const total = countResult[0]?.count ?? 0;
  return { suppressions, total, page, limit };
}
