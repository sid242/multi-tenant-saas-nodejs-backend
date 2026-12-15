import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  platformWhatsAppAccounts,
  platformWhatsAppMessages,
  platformWhatsAppPhoneNumbers,
  platformWhatsAppTemplates,
  tenants,
  whatsAppBusinessAccounts,
  whatsAppCampaigns,
  whatsAppContacts,
  whatsAppConversations,
  whatsAppMessages,
  whatsAppPhoneNumbers,
  whatsAppTemplates,
  whatsAppUsageRecords,
  type PlatformWhatsAppAccount,
  type PlatformWhatsAppMessage,
  type PlatformWhatsAppPhoneNumber,
  type PlatformWhatsAppTemplate,
} from '@/db/schema/index';
import { primaryDbHandle } from '@/db/tenancy/context';
import { withPlatformTransaction } from '@/db/tenancy/rls';
import { decrypt, encrypt } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { escapeLike } from '@/lib/utils';

import { metaWhatsAppProvider } from '../providers/meta-cloud-api.provider';

/** Read-only control-plane projections; never expose tokens, message bodies or consent metadata. */
export async function listCrossTenantOperations(
  resource: 'conversations' | 'campaigns' | 'contacts',
  query: PlatformWhatsAppQueryDto,
) {
  const page = query?.page ?? 1;
  const limit = query?.limit ?? 20;
  return withPlatformTransaction(async (tx) => {
    const table =
      resource === 'conversations'
        ? whatsAppConversations
        : resource === 'campaigns'
          ? whatsAppCampaigns
          : whatsAppContacts;
    const conditions = [];
    if (query?.tenantId) conditions.push(eq(table.tenantId, query.tenantId));
    if (query?.search) {
      conditions.push(ilike(tenants.name, `%${escapeLike(query.search)}%`));
    }
    const where = and(...conditions);
    const common = {
      id: table.id,
      tenantId: table.tenantId,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
      createdAt: table.createdAt,
    };
    const projection =
      resource === 'conversations'
        ? {
            ...common,
            status: whatsAppConversations.status,
            unreadCount: whatsAppConversations.unreadCount,
            lastMessageAt: whatsAppConversations.lastMessageAt,
          }
        : resource === 'campaigns'
          ? {
              ...common,
              name: whatsAppCampaigns.name,
              status: whatsAppCampaigns.status,
              totalRecipients: whatsAppCampaigns.totalRecipients,
              deliveredCount: whatsAppCampaigns.deliveredCount,
              failedCount: whatsAppCampaigns.failedCount,
            }
          : {
              ...common,
              displayName: whatsAppContacts.displayName,
              phoneNumber: whatsAppContacts.phoneNumber,
            };
    const [items, counts] = await Promise.all([
      tx
        .select(projection)
        .from(table)
        .leftJoin(tenants, eq(table.tenantId, tenants.id))
        .where(where)
        .orderBy(desc(table.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(table)
        .leftJoin(tenants, eq(table.tenantId, tenants.id))
        .where(where),
    ]);
    return { items, total: counts?.[0]?.count ?? 0, page, limit };
  });
}

// ---------------------------------------------------------------------------
// DTO Schemas
// ---------------------------------------------------------------------------

export const connectPlatformWhatsAppSchema = z.object({
  wabaId: z.string().trim().min(3).max(100),
  businessId: z.string().trim().max(100).optional().nullable(),
  displayName: z.string().trim().min(2).max(120),
  accessToken: z.string().trim().min(10),
  metaPhoneNumberId: z.string().trim().min(3).max(100).optional(),
  displayPhoneNumber: z.string().trim().min(5).max(30).optional(),
  verifiedName: z.string().trim().max(120).optional(),
});
export type ConnectPlatformWhatsAppDto = z.infer<typeof connectPlatformWhatsAppSchema>;

export const addPlatformPhoneNumberSchema = z.object({
  metaPhoneNumberId: z.string().trim().min(3).max(100),
  displayPhoneNumber: z.string().trim().min(5).max(30),
  verifiedName: z.string().trim().max(120).optional(),
  isDefault: z.boolean().optional().default(false),
});
export type AddPlatformPhoneNumberDto = z.infer<typeof addPlatformPhoneNumberSchema>;

export const createPlatformWhatsAppTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(512)
    .regex(/^[a-z0-9_]+$/, 'Template name must be lowercase alphanumeric with underscores'),
  category: z.enum(['AUTHENTICATION', 'UTILITY', 'MARKETING']),
  language: z.string().trim().min(2).max(20).default('en'),
  components: z.array(z.record(z.string(), z.unknown())).default([]),
  status: z.enum(['DRAFT', 'APPROVED']).optional().default('DRAFT'),
});
export type CreatePlatformWhatsAppTemplateDto = z.infer<
  typeof createPlatformWhatsAppTemplateSchema
>;

export const sendPlatformWhatsAppMessageSchema = z.object({
  toPhone: z.string().trim().min(7).max(30),
  phoneNumberId: z.string().uuid().optional(),
  templateId: z.string().uuid().optional(),
  textBody: z.string().trim().min(1).max(4096).optional(),
  templateVariables: z.array(z.string()).optional().default([]),
});
export type SendPlatformWhatsAppMessageDto = z.infer<typeof sendPlatformWhatsAppMessageSchema>;

export const platformWhatsAppQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  tenantId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(50).optional(),
});
export type PlatformWhatsAppQueryDto = z.infer<typeof platformWhatsAppQuerySchema>;

export const idParamSchema = z.object({ id: z.string().uuid() });
export const tenantIdParamSchema = z.object({ tenantId: z.string().uuid() });

export interface SafePlatformWhatsAppAccount {
  id: string;
  wabaId: string;
  businessId: string | null;
  displayName: string;
  connectionStatus: string;
  tokenExpiresAt: Date | null;
  connectedAt: Date | null;
  disconnectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toSafePlatformAccount(row: PlatformWhatsAppAccount): SafePlatformWhatsAppAccount {
  return {
    id: row.id,
    wabaId: row.wabaId,
    businessId: row.businessId,
    displayName: row.displayName,
    connectionStatus: row.connectionStatus,
    tokenExpiresAt: row.tokenExpiresAt,
    connectedAt: row.connectedAt,
    disconnectedAt: row.disconnectedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Platform-Owned WhatsApp Business
// ---------------------------------------------------------------------------

/** Gets the active platform-owned WhatsApp Business account (without encrypted token). */
export async function getPlatformAccount(): Promise<SafePlatformWhatsAppAccount | null> {
  const db = primaryDbHandle();
  const [account] = await db
    .select()
    .from(platformWhatsAppAccounts)
    .orderBy(desc(platformWhatsAppAccounts.createdAt))
    .limit(1);
  return account ? toSafePlatformAccount(account) : null;
}

/** Connects or updates the platform-owned WhatsApp Business account. */
export async function connectPlatformAccount(
  staffId: string,
  input: ConnectPlatformWhatsAppDto,
): Promise<SafePlatformWhatsAppAccount> {
  const db = primaryDbHandle();
  const encryptedAccessToken = encrypt(input.accessToken, { context: 'whatsapp-token' });
  const now = new Date();

  const [existing] = await db
    .select()
    .from(platformWhatsAppAccounts)
    .where(eq(platformWhatsAppAccounts.wabaId, input.wabaId))
    .limit(1);

  let saved: PlatformWhatsAppAccount;
  if (existing) {
    const [updated] = await db
      .update(platformWhatsAppAccounts)
      .set({
        businessId: input.businessId ?? existing.businessId,
        displayName: input.displayName,
        encryptedAccessToken,
        connectionStatus: 'CONNECTED',
        connectedById: staffId,
        connectedAt: now,
        disconnectedAt: null,
      })
      .where(eq(platformWhatsAppAccounts.id, existing.id))
      .returning();
    if (!updated) throw AppError.internal('Failed to update platform WhatsApp account');
    saved = updated;
  } else {
    const [created] = await db
      .insert(platformWhatsAppAccounts)
      .values({
        wabaId: input.wabaId,
        businessId: input.businessId ?? null,
        displayName: input.displayName,
        encryptedAccessToken,
        connectionStatus: 'CONNECTED',
        connectedById: staffId,
        connectedAt: now,
      })
      .returning();
    if (!created) throw AppError.internal('Failed to create platform WhatsApp account');
    saved = created;
  }

  if (input.metaPhoneNumberId && input.displayPhoneNumber) {
    await db
      .insert(platformWhatsAppPhoneNumbers)
      .values({
        businessAccountId: saved.id,
        metaPhoneNumberId: input.metaPhoneNumberId,
        displayPhoneNumber: input.displayPhoneNumber,
        verifiedName: input.verifiedName ?? input.displayName,
        isDefault: true,
        status: 'CONNECTED',
        lastSyncedAt: now,
      })
      .onConflictDoUpdate({
        target: platformWhatsAppPhoneNumbers.metaPhoneNumberId,
        set: {
          displayPhoneNumber: input.displayPhoneNumber,
          verifiedName: input.verifiedName ?? input.displayName,
          status: 'CONNECTED',
          lastSyncedAt: now,
        },
      });
  }

  return toSafePlatformAccount(saved);
}

/** Disconnects the platform-owned WhatsApp Business account. */
export async function disconnectPlatformAccount(): Promise<{ disconnected: boolean }> {
  const db = primaryDbHandle();
  const [account] = await db
    .select({ id: platformWhatsAppAccounts.id })
    .from(platformWhatsAppAccounts)
    .orderBy(desc(platformWhatsAppAccounts.createdAt))
    .limit(1);
  if (!account) throw AppError.notFound('No platform WhatsApp Business account connected');

  await db
    .update(platformWhatsAppAccounts)
    .set({ connectionStatus: 'DISCONNECTED', disconnectedAt: new Date() })
    .where(eq(platformWhatsAppAccounts.id, account.id));
  return { disconnected: true };
}

/** Lists phone numbers for the platform-owned WhatsApp account. */
export async function listPlatformPhoneNumbers(): Promise<PlatformWhatsAppPhoneNumber[]> {
  const db = primaryDbHandle();
  const account = await getPlatformAccount();
  if (!account) return [];
  return db
    .select()
    .from(platformWhatsAppPhoneNumbers)
    .where(eq(platformWhatsAppPhoneNumbers.businessAccountId, account.id))
    .orderBy(
      desc(platformWhatsAppPhoneNumbers.isDefault),
      desc(platformWhatsAppPhoneNumbers.createdAt),
    );
}

/** Adds a phone number to the platform-owned WhatsApp account. */
export async function addPlatformPhoneNumber(
  input: AddPlatformPhoneNumberDto,
): Promise<PlatformWhatsAppPhoneNumber> {
  const db = primaryDbHandle();
  const account = await getPlatformAccount();
  if (!account) throw AppError.badRequest('Connect a platform WhatsApp Business account first');

  if (input.isDefault) {
    await db
      .update(platformWhatsAppPhoneNumbers)
      .set({ isDefault: false })
      .where(eq(platformWhatsAppPhoneNumbers.businessAccountId, account.id));
  }

  const [created] = await db
    .insert(platformWhatsAppPhoneNumbers)
    .values({
      businessAccountId: account.id,
      metaPhoneNumberId: input.metaPhoneNumberId,
      displayPhoneNumber: input.displayPhoneNumber,
      verifiedName: input.verifiedName ?? account.displayName,
      isDefault: input.isDefault ?? false,
      status: 'CONNECTED',
      lastSyncedAt: new Date(),
    })
    .returning();
  if (!created) throw AppError.internal('Failed to add platform WhatsApp phone number');
  return created;
}

/** Lists platform-owned WhatsApp templates. */
export async function listPlatformTemplates(query: PlatformWhatsAppQueryDto): Promise<{
  templates: PlatformWhatsAppTemplate[];
  total: number;
  page: number;
  limit: number;
}> {
  const db = primaryDbHandle();
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (query.status) {
    conditions.push(eq(platformWhatsAppTemplates.status, query.status as never));
  }
  if (query.search) {
    conditions.push(ilike(platformWhatsAppTemplates.name, `%${escapeLike(query.search)}%`));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [templates, countRows] = await Promise.all([
    db
      .select()
      .from(platformWhatsAppTemplates)
      .where(whereClause)
      .orderBy(desc(platformWhatsAppTemplates.updatedAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformWhatsAppTemplates)
      .where(whereClause),
  ]);

  return { templates, total: countRows[0]?.count ?? 0, page, limit };
}

/** Creates a platform-owned WhatsApp template. */
export async function createPlatformTemplate(
  staffId: string,
  input: CreatePlatformWhatsAppTemplateDto,
): Promise<PlatformWhatsAppTemplate> {
  const db = primaryDbHandle();
  const account = await getPlatformAccount();
  if (!account) throw AppError.badRequest('Connect a platform WhatsApp Business account first');

  const [dup] = await db
    .select({ id: platformWhatsAppTemplates.id })
    .from(platformWhatsAppTemplates)
    .where(
      and(
        eq(platformWhatsAppTemplates.businessAccountId, account.id),
        eq(platformWhatsAppTemplates.name, input.name),
        eq(platformWhatsAppTemplates.language, input.language),
      ),
    )
    .limit(1);
  if (dup) throw AppError.conflict('Template with this name and language already exists');

  const [created] = await db
    .insert(platformWhatsAppTemplates)
    .values({
      businessAccountId: account.id,
      name: input.name,
      category: input.category,
      language: input.language,
      components: input.components,
      status: input.status ?? 'DRAFT',
      approvedAt: input.status === 'APPROVED' ? new Date() : null,
      createdById: staffId,
      updatedById: staffId,
    })
    .returning();
  if (!created) throw AppError.internal('Failed to create platform WhatsApp template');
  return created;
}

/** Deletes a platform-owned WhatsApp template. */
export async function deletePlatformTemplate(id: string): Promise<{ success: boolean }> {
  const db = primaryDbHandle();
  const [deleted] = await db
    .delete(platformWhatsAppTemplates)
    .where(eq(platformWhatsAppTemplates.id, id))
    .returning({ id: platformWhatsAppTemplates.id });
  if (!deleted) throw AppError.notFound('Platform WhatsApp template not found');
  return { success: true };
}

/** Sends a WhatsApp message from the platform-owned account. */
export async function sendPlatformMessage(
  staffId: string,
  input: SendPlatformWhatsAppMessageDto,
): Promise<PlatformWhatsAppMessage> {
  const db = primaryDbHandle();
  const [account] = await db
    .select()
    .from(platformWhatsAppAccounts)
    .where(eq(platformWhatsAppAccounts.connectionStatus, 'CONNECTED'))
    .orderBy(desc(platformWhatsAppAccounts.createdAt))
    .limit(1);
  if (!account) throw AppError.badRequest('No connected platform WhatsApp Business account');

  const [phone] = await db
    .select()
    .from(platformWhatsAppPhoneNumbers)
    .where(
      input.phoneNumberId
        ? and(
            eq(platformWhatsAppPhoneNumbers.id, input.phoneNumberId),
            eq(platformWhatsAppPhoneNumbers.businessAccountId, account.id),
          )
        : eq(platformWhatsAppPhoneNumbers.businessAccountId, account.id),
    )
    .orderBy(desc(platformWhatsAppPhoneNumbers.isDefault))
    .limit(1);
  if (!phone) throw AppError.badRequest('No platform WhatsApp phone number configured');

  let template: PlatformWhatsAppTemplate | undefined;
  if (input.templateId) {
    const [found] = await db
      .select()
      .from(platformWhatsAppTemplates)
      .where(eq(platformWhatsAppTemplates.id, input.templateId))
      .limit(1);
    if (!found) throw AppError.notFound('Platform WhatsApp template not found');
    template = found;
  } else if (!input.textBody) {
    throw AppError.badRequest('Provide either templateId or textBody');
  }

  const accessToken = decrypt(account.encryptedAccessToken, { context: 'whatsapp-token' });
  const messageType = template ? 'TEMPLATE' : 'TEXT';
  const bodyPreview = template ? `[Template: ${template.name}]` : (input.textBody ?? '');

  const [record] = await db
    .insert(platformWhatsAppMessages)
    .values({
      businessAccountId: account.id,
      phoneNumberId: phone.id,
      templateId: template?.id ?? null,
      toPhone: input.toPhone,
      messageType,
      bodyPreview,
      status: 'QUEUED',
      sentById: staffId,
    })
    .returning();
  if (!record) throw AppError.internal('Failed to record WhatsApp message');

  try {
    const response = template
      ? await metaWhatsAppProvider.sendTemplateMessage({
          phoneNumberId: phone.metaPhoneNumberId,
          accessToken,
          to: input.toPhone,
          template: {
            name: template.name,
            language: { code: template.language },
            components:
              input.templateVariables.length > 0
                ? [
                    {
                      type: 'body',
                      parameters: input.templateVariables.map((v) => ({ type: 'text', text: v })),
                    },
                  ]
                : undefined,
          },
        })
      : await metaWhatsAppProvider.sendTextMessage({
          phoneNumberId: phone.metaPhoneNumberId,
          accessToken,
          to: input.toPhone,
          text: input.textBody!,
        });

    const [updated] = await db
      .update(platformWhatsAppMessages)
      .set({
        status: 'SENT',
        metaMessageId: response.providerMessageId ?? null,
        sentAt: new Date(),
      })
      .where(eq(platformWhatsAppMessages.id, record.id))
      .returning();
    if (!updated) throw AppError.internal('Failed to update WhatsApp message status');
    return updated;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Failed to send WhatsApp message';
    await db
      .update(platformWhatsAppMessages)
      .set({ status: 'FAILED', errorMessage })
      .where(eq(platformWhatsAppMessages.id, record.id));
    throw AppError.badRequest(errorMessage);
  }
}

/** Lists outbound WhatsApp messages sent from the platform account. */
export async function listPlatformMessages(query: PlatformWhatsAppQueryDto): Promise<{
  messages: PlatformWhatsAppMessage[];
  total: number;
  page: number;
  limit: number;
}> {
  const db = primaryDbHandle();
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (query.status) conditions.push(eq(platformWhatsAppMessages.status, query.status as never));
  if (query.search) {
    const pattern = `%${escapeLike(query.search)}%`;
    conditions.push(
      or(
        ilike(platformWhatsAppMessages.toPhone, pattern),
        ilike(platformWhatsAppMessages.bodyPreview, pattern),
      )!,
    );
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [messages, countRows] = await Promise.all([
    db
      .select()
      .from(platformWhatsAppMessages)
      .where(whereClause)
      .orderBy(desc(platformWhatsAppMessages.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(platformWhatsAppMessages)
      .where(whereClause),
  ]);

  return { messages, total: countRows[0]?.count ?? 0, page, limit };
}

// ---------------------------------------------------------------------------
// Cross-Tenant WhatsApp Oversight
// ---------------------------------------------------------------------------

/** Lists WhatsApp Business accounts across all tenants (never exposing tokens). */
export async function listCrossTenantAccounts(query: PlatformWhatsAppQueryDto) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(whatsAppBusinessAccounts.tenantId, query.tenantId));
    if (query.status) {
      conditions.push(eq(whatsAppBusinessAccounts.connectionStatus, query.status as never));
    }
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      conditions.push(
        or(
          ilike(whatsAppBusinessAccounts.displayName, pattern),
          ilike(whatsAppBusinessAccounts.wabaId, pattern),
        )!,
      );
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRows] = await Promise.all([
      tx
        .select({
          id: whatsAppBusinessAccounts.id,
          tenantId: whatsAppBusinessAccounts.tenantId,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
          wabaId: whatsAppBusinessAccounts.wabaId,
          businessId: whatsAppBusinessAccounts.businessId,
          displayName: whatsAppBusinessAccounts.displayName,
          connectionStatus: whatsAppBusinessAccounts.connectionStatus,
          tokenExpiresAt: whatsAppBusinessAccounts.tokenExpiresAt,
          connectedAt: whatsAppBusinessAccounts.connectedAt,
          disconnectedAt: whatsAppBusinessAccounts.disconnectedAt,
          createdAt: whatsAppBusinessAccounts.createdAt,
        })
        .from(whatsAppBusinessAccounts)
        .leftJoin(tenants, eq(whatsAppBusinessAccounts.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(whatsAppBusinessAccounts.createdAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(whatsAppBusinessAccounts)
        .where(whereClause),
    ]);

    return { accounts: rows, total: countRows[0]?.count ?? 0, page, limit };
  });
}

/** Disconnects a tenant's WhatsApp Business account from the platform control plane. */
export async function disconnectCrossTenantAccount(tenantId: string) {
  return withPlatformTransaction(async (tx) => {
    const [updated] = await tx
      .update(whatsAppBusinessAccounts)
      .set({ connectionStatus: 'DISCONNECTED', disconnectedAt: new Date() })
      .where(eq(whatsAppBusinessAccounts.tenantId, tenantId))
      .returning({ id: whatsAppBusinessAccounts.id });
    if (!updated) throw AppError.notFound('Tenant WhatsApp account not found');
    return { disconnected: true };
  });
}

/** Lists WhatsApp phone numbers across all tenants. */
export async function listCrossTenantPhoneNumbers(query: PlatformWhatsAppQueryDto) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(whatsAppPhoneNumbers.tenantId, query.tenantId));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      conditions.push(
        or(
          ilike(whatsAppPhoneNumbers.displayPhoneNumber, pattern),
          ilike(whatsAppPhoneNumbers.verifiedName, pattern),
        )!,
      );
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRows] = await Promise.all([
      tx
        .select({
          phone: whatsAppPhoneNumbers,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
        })
        .from(whatsAppPhoneNumbers)
        .leftJoin(tenants, eq(whatsAppPhoneNumbers.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(whatsAppPhoneNumbers.createdAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(whatsAppPhoneNumbers)
        .where(whereClause),
    ]);

    return {
      phoneNumbers: rows.map((r) => ({
        ...r.phone,
        tenantName: r.tenantName,
        tenantSlug: r.tenantSlug,
      })),
      total: countRows[0]?.count ?? 0,
      page,
      limit,
    };
  });
}

/** Lists WhatsApp templates across all tenants. */
export async function listCrossTenantTemplates(query: PlatformWhatsAppQueryDto) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(whatsAppTemplates.tenantId, query.tenantId));
    if (query.status) conditions.push(eq(whatsAppTemplates.status, query.status as never));
    if (query.search) {
      conditions.push(ilike(whatsAppTemplates.name, `%${escapeLike(query.search)}%`));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRows] = await Promise.all([
      tx
        .select({
          template: whatsAppTemplates,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
        })
        .from(whatsAppTemplates)
        .leftJoin(tenants, eq(whatsAppTemplates.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(whatsAppTemplates.updatedAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(whatsAppTemplates)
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

/** Lists WhatsApp message logs across all tenants. */
export async function listCrossTenantMessages(query: PlatformWhatsAppQueryDto) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(whatsAppMessages.tenantId, query.tenantId));
    if (query.status) conditions.push(eq(whatsAppMessages.internalStatus, query.status as never));
    if (query.search) {
      conditions.push(ilike(whatsAppMessages.body, `%${escapeLike(query.search)}%`));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRows] = await Promise.all([
      tx
        .select({
          message: whatsAppMessages,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
        })
        .from(whatsAppMessages)
        .leftJoin(tenants, eq(whatsAppMessages.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(whatsAppMessages.createdAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(whatsAppMessages)
        .where(whereClause),
    ]);

    return {
      messages: rows.map((r) => ({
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

/** Lists WhatsApp usage records across all tenants. */
export async function listCrossTenantUsage(query: PlatformWhatsAppQueryDto) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  return withPlatformTransaction(async (tx) => {
    const conditions = [];
    if (query.tenantId) conditions.push(eq(whatsAppUsageRecords.tenantId, query.tenantId));
    if (query.search) conditions.push(ilike(tenants.name, `%${escapeLike(query.search)}%`));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRows] = await Promise.all([
      tx
        .select({
          usage: whatsAppUsageRecords,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
        })
        .from(whatsAppUsageRecords)
        .leftJoin(tenants, eq(whatsAppUsageRecords.tenantId, tenants.id))
        .where(whereClause)
        .orderBy(desc(whatsAppUsageRecords.createdAt))
        .limit(limit)
        .offset(offset),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(whatsAppUsageRecords)
        .leftJoin(tenants, eq(whatsAppUsageRecords.tenantId, tenants.id))
        .where(whereClause),
    ]);

    return {
      usage: rows.map((r) => ({
        ...r.usage,
        tenantName: r.tenantName,
        tenantSlug: r.tenantSlug,
      })),
      total: countRows[0]?.count ?? 0,
      page,
      limit,
    };
  });
}
