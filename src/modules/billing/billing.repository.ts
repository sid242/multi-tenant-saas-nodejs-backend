import {
  and,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  lt,
  sql,
} from 'drizzle-orm';

import { db, type DbExecutor } from '@/config/db';
import {
  appModules,
  billingWebhooks,
  entitlementDefinitions,
  files,
  invoices,
  invoiceSequences,
  payments,
  planEntitlements,
  planModules,
  plans,
  refunds,
  roles,
  subscriptionChanges,
  subscriptionEvents,
  subscriptions,
  tenantEntitlementOverrides,
  tenantInvitations,
  tenantMembers,
  tenants,
  tenantUsageRecords,
  type BillingWebhook,
  type EntitlementDefinition,
  type Invoice,
  type NewBillingWebhook,
  type NewInvoice,
  type NewPayment,
  type NewPlan,
  type NewRefund,
  type NewSubscription,
  type NewSubscriptionChange,
  type NewSubscriptionEvent,
  type Payment,
  type Plan,
  type Refund,
  type Subscription,
  type SubscriptionChange,
  type SubscriptionEvent,
  type TenantEntitlementOverride,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { resolveActorStaffId } from '@/db/tenancy/actor-staff';
import { resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import type {
  ListPaymentsQueryDto,
  ListPlansQueryDto,
  ListPlatformPaymentsQueryDto,
  ListPlatformSubscriptionsQueryDto,
} from './billing.dto';
import {
  DEFAULT_ENTITLEMENT_DEFINITIONS,
  getDefaultPlanEntitlements,
} from './entitlements.defaults';

export interface PlanWithModules extends Plan {
  modules: string[];
  entitlements?: Record<string, unknown>;
}

export interface SubscriptionWithPlan extends Subscription {
  plan: PlanWithModules | null;
}

export interface TenantUsage {
  members: number;
  activeMembers?: number;
  storageBytes: number;
  customRoles: number;
  metrics?: Record<string, number>;
}

export interface InvoiceWithDetails extends Invoice {
  tenantName?: string;
  planName?: string | null;
}

// ==========================================
// 1. Plan Repository Operations
// ==========================================

/**
 * Finds plan by key.
 * @param key - Input parameter.
 * @param tx - Input parameter.
 */
export async function findPlanByKey(key: string, tx?: DbExecutor): Promise<PlanWithModules | null> {
  const client = tx ?? db;
  const [record] = await client
    .select()
    .from(plans)
    .where(eq(plans.key, key.toUpperCase()))
    .limit(1);

  if (!record) return null;
  const modules = await getPlanModuleKeys(record.id);
  const planEnts = await findPlanEntitlements(record.id);
  const fallbackEnts = getDefaultPlanEntitlements(record.key);
  const entitlements = Object.keys(planEnts).length > 0 ? planEnts : fallbackEnts;

  return { ...record, modules, entitlements };
}

/**
 * Finds plan by id.
 * @param id - Input parameter.
 * @param tx - Input parameter.
 */
export async function findPlanById(id: string, tx?: DbExecutor): Promise<PlanWithModules | null> {
  const client = tx ?? db;
  const [record] = await client.select().from(plans).where(eq(plans.id, id)).limit(1);
  if (!record) return null;
  const modules = await getPlanModuleKeys(record.id);
  const planEnts = await findPlanEntitlements(record.id);
  const fallbackEnts = getDefaultPlanEntitlements(record.key);
  const entitlements = Object.keys(planEnts).length > 0 ? planEnts : fallbackEnts;

  return { ...record, modules, entitlements };
}

/** Finds active public plans. */
export async function findActivePublicPlans(): Promise<PlanWithModules[]> {
  const rows = await db
    .select()
    .from(plans)
    .where(and(eq(plans.isActive, true), eq(plans.isPublic, true)))
    .orderBy(plans.sortOrder, plans.priceMonthlyMinor);

  return Promise.all(
    (rows ?? []).map(async (p) => {
      const modules = await getPlanModuleKeys(p.id);
      const planEnts = await findPlanEntitlements(p.id);
      const fallbackEnts = getDefaultPlanEntitlements(p.key);
      const entitlements = Object.keys(planEnts).length > 0 ? planEnts : fallbackEnts;
      return { ...p, modules, entitlements };
    }),
  );
}

/**
 * Finds all plans.
 * @param options - Input parameter.
 */
export async function findAllPlans(
  options?: Partial<ListPlansQueryDto>,
): Promise<PlanWithModules[]> {
  const conditions = [];

  if (
    options?.status === 'active' ||
    (!options?.includeInactive && options?.status !== 'inactive' && options?.status !== 'all')
  ) {
    conditions.push(eq(plans.isActive, true));
  } else if (options?.status === 'inactive') {
    conditions.push(eq(plans.isActive, false));
  }

  if (options?.search) {
    const searchPattern = `%${options.search}%`;
    conditions.push(
      sql`(${plans.name} ILIKE ${searchPattern} OR ${plans.key} ILIKE ${searchPattern})`,
    );
  }

  if (options?.billingInterval && options.billingInterval !== 'ALL') {
    conditions.push(eq(plans.billingInterval, options.billingInterval));
  }

  if (options?.currency) {
    conditions.push(eq(plans.currency, options.currency.toUpperCase()));
  }

  if (options?.minPriceMinor !== undefined) {
    conditions.push(sql`${plans.priceMonthlyMinor} >= ${options.minPriceMinor}`);
  }

  if (options?.maxPriceMinor !== undefined) {
    conditions.push(sql`${plans.priceMonthlyMinor} <= ${options.maxPriceMinor}`);
  }

  if (options?.createdAfter) {
    conditions.push(sql`${plans.createdAt} >= ${options.createdAfter}`);
  }

  if (options?.createdBefore) {
    conditions.push(sql`${plans.createdAt} <= ${options.createdBefore}`);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(plans)
    .where(whereClause)
    .orderBy(plans.sortOrder, plans.priceMonthlyMinor);

  const mapped = await Promise.all(
    (rows ?? []).map(async (p) => {
      const modules = await getPlanModuleKeys(p.id);
      const planEnts = await findPlanEntitlements(p.id);
      const fallbackEnts = getDefaultPlanEntitlements(p.key);
      const entitlements = Object.keys(planEnts).length > 0 ? planEnts : fallbackEnts;

      return {
        ...p,
        modules,
        entitlements,
      };
    }),
  );

  if (options?.entitlement) {
    const filterKey = options.entitlement.trim();
    return mapped.filter((p) => {
      const val = p.entitlements?.[filterKey];
      return val !== undefined && val !== null && val !== false && val !== 0;
    });
  }

  return mapped;
}

/**
 * Retrieves plan module keys.
 * @param planId - Input parameter.
 */
export async function getPlanModuleKeys(planId: string): Promise<string[]> {
  const rows = await db
    .select({ key: appModules.key })
    .from(planModules)
    .innerJoin(appModules, eq(planModules.moduleId, appModules.id))
    .where(eq(planModules.planId, planId));

  return (rows ?? []).map((r) => r.key);
}

/**
 * Creates plan.
 * @param data - Input parameter.
 * @param moduleKeys - Input parameter.
 * @param entitlementsMap - Input parameter.
 */
export async function createPlan(
  data: NewPlan,
  moduleKeys?: string[],
  entitlementsMap?: Record<string, unknown>,
): Promise<PlanWithModules> {
  return db.transaction(async (tx) => {
    const [record] = await tx.insert(plans).values(data).returning();
    if (!record) throw new Error('Failed to create plan record');

    if (moduleKeys?.length) {
      const moduleRows = await tx
        .select({ id: appModules.id })
        .from(appModules)
        .where(inArray(appModules.key, moduleKeys));

      if (moduleRows.length > 0) {
        await tx.insert(planModules).values(
          moduleRows.map((m) => ({
            planId: record.id,
            moduleId: m.id,
          })),
        );
      }
    }

    if (entitlementsMap && Object.keys(entitlementsMap).length > 0) {
      await setPlanEntitlements(record.id, entitlementsMap, tx);
    }

    const modules = await tx
      .select({ key: appModules.key })
      .from(planModules)
      .innerJoin(appModules, eq(planModules.moduleId, appModules.id))
      .where(eq(planModules.planId, record.id));

    const planEnts = await findPlanEntitlements(record.id);

    return {
      ...record,
      modules: modules.map((m) => m.key),
      entitlements: planEnts,
    };
  });
}

/**
 * Updates plan.
 * @param id - Input parameter.
 * @param data - Input parameter.
 * @param moduleKeys - Input parameter.
 * @param entitlementsMap - Input parameter.
 */
export async function updatePlan(
  id: string,
  data: Partial<NewPlan>,
  moduleKeys?: string[],
  entitlementsMap?: Record<string, unknown>,
): Promise<PlanWithModules | null> {
  return db.transaction(async (tx) => {
    const [record] = await tx
      .update(plans)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(plans.id, id))
      .returning();

    if (!record) return null;

    if (moduleKeys !== undefined) {
      await tx.delete(planModules).where(eq(planModules.planId, id));
      if (moduleKeys.length > 0) {
        const moduleRows = await tx
          .select({ id: appModules.id })
          .from(appModules)
          .where(inArray(appModules.key, moduleKeys));

        if (moduleRows.length > 0) {
          await tx.insert(planModules).values(
            moduleRows.map((m) => ({
              planId: id,
              moduleId: m.id,
            })),
          );
        }
      }
    }

    if (entitlementsMap && Object.keys(entitlementsMap).length > 0) {
      await setPlanEntitlements(id, entitlementsMap, tx);
    }

    const modules = await tx
      .select({ key: appModules.key })
      .from(planModules)
      .innerJoin(appModules, eq(planModules.moduleId, appModules.id))
      .where(eq(planModules.planId, id));

    const planEnts = await findPlanEntitlements(id);

    return {
      ...record,
      modules: modules.map((m) => m.key),
      entitlements: planEnts,
    };
  });
}

// ==========================================
// 2. Entitlement Definitions & Mappings
// ==========================================

/** Finds entitlement definitions. */
export async function findEntitlementDefinitions(): Promise<EntitlementDefinition[]> {
  const rows = await db.select().from(entitlementDefinitions);
  if (rows.length < DEFAULT_ENTITLEMENT_DEFINITIONS.length) {
    try {
      await db
        .insert(entitlementDefinitions)
        .values(
          DEFAULT_ENTITLEMENT_DEFINITIONS.map((def) => ({
            key: def.key,
            label: def.label,
            description: def.description,
            type: def.type,
            unit: def.unit,
            validation: def.validation,
            defaultValue: def.defaultValue,
          })),
        )
        .onConflictDoNothing();
      return db.select().from(entitlementDefinitions);
    } catch {
      return rows;
    }
  }
  return rows;
}

/**
 * Finds plan entitlements.
 * @param planId - Input parameter.
 */
export async function findPlanEntitlements(planId: string): Promise<Record<string, unknown>> {
  const rows = await db.select().from(planEntitlements).where(eq(planEntitlements.planId, planId));

  const result: Record<string, unknown> = {};
  for (const r of rows ?? []) {
    result[r.entitlementKey] = r.value;
  }
  return result;
}

/**
 * Sets plan entitlements.
 * @param planId - Input parameter.
 * @param entitlementsMap - Input parameter.
 * @param tx - Input parameter.
 */
export async function setPlanEntitlements(
  planId: string,
  entitlementsMap: Record<string, unknown>,
  tx?: DbExecutor,
): Promise<void> {
  const client = tx ?? db;
  for (const [key, value] of Object.entries(entitlementsMap)) {
    const [existing] = await client
      .select()
      .from(planEntitlements)
      .where(and(eq(planEntitlements.planId, planId), eq(planEntitlements.entitlementKey, key)))
      .limit(1);

    if (existing) {
      await client
        .update(planEntitlements)
        .set({ value, updatedAt: new Date() })
        .where(eq(planEntitlements.id, existing.id));
    } else {
      await client.insert(planEntitlements).values({
        planId,
        entitlementKey: key,
        value,
      });
    }
  }
}

/**
 * Finds tenant entitlement overrides.
 * @param tenantId - Input parameter.
 */
export async function findTenantEntitlementOverrides(
  tenantId: string,
): Promise<TenantEntitlementOverride[]> {
  return db
    .select()
    .from(tenantEntitlementOverrides)
    .where(
      and(
        eq(tenantEntitlementOverrides.tenantId, tenantId),
        sql`(${tenantEntitlementOverrides.expiresAt} IS NULL OR ${tenantEntitlementOverrides.expiresAt} > now())`,
      ),
    );
}

/**
 * Sets tenant entitlement override.
 * @param data - Input parameter.
 */
export async function setTenantEntitlementOverride(data: {
  tenantId: string;
  entitlementKey: string;
  value: unknown;
  expiresAt?: Date | null;
  reason?: string;
  createdBy?: string;
}): Promise<TenantEntitlementOverride> {
  const createdByStaffId = await resolveActorStaffId(data.createdBy, db);
  const [existing] = await db
    .select()
    .from(tenantEntitlementOverrides)
    .where(
      and(
        eq(tenantEntitlementOverrides.tenantId, data.tenantId),
        eq(tenantEntitlementOverrides.entitlementKey, data.entitlementKey),
      ),
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(tenantEntitlementOverrides)
      .set({
        value: data.value,
        expiresAt: data.expiresAt,
        reason: data.reason,
        createdBy: data.createdBy ?? 'system',
        createdByStaffId,
        updatedAt: new Date(),
      })
      .where(eq(tenantEntitlementOverrides.id, existing.id))
      .returning();
    return updated!;
  }

  const [created] = await db
    .insert(tenantEntitlementOverrides)
    .values({
      tenantId: data.tenantId,
      entitlementKey: data.entitlementKey,
      value: data.value,
      expiresAt: data.expiresAt,
      reason: data.reason,
      createdBy: data.createdBy ?? 'system',
      createdByStaffId,
    })
    .returning();
  return created!;
}

/**
 * Removes tenant entitlement override.
 * @param tenantId - Input parameter.
 * @param entitlementKey - Input parameter.
 */
export async function removeTenantEntitlementOverride(
  tenantId: string,
  entitlementKey: string,
): Promise<boolean> {
  const result = await db
    .delete(tenantEntitlementOverrides)
    .where(
      and(
        eq(tenantEntitlementOverrides.tenantId, tenantId),
        eq(tenantEntitlementOverrides.entitlementKey, entitlementKey),
      ),
    )
    .returning();
  return (result?.length ?? 0) > 0;
}

// ==========================================
// 3. Subscription Management & Lifecycle
// ==========================================

/**
 * Finds tenant subscription.
 * @param tenantId - Input parameter.
 */
export async function findTenantSubscription(tenantId: string): Promise<Subscription | null> {
  const [record] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.tenantId, tenantId))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  return record ?? null;
}

/**
 * Finds tenant subscription with plan.
 * @param tenantId - Input parameter.
 */
export async function findTenantSubscriptionWithPlan(
  tenantId: string,
): Promise<SubscriptionWithPlan | null> {
  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.tenantId, tenantId))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  if (!sub) return null;

  const plan = await findPlanById(sub.planId);
  return { ...sub, plan };
}

/**
 * Creates subscription.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function createSubscription(
  data: NewSubscription,
  tx?: DbExecutor,
): Promise<Subscription> {
  const client = tx ?? db;
  const [record] = await client.insert(subscriptions).values(data).returning();
  if (!record) throw new Error('Failed to create subscription record');
  return record;
}

/**
 * Updates subscription.
 * @param id - Input parameter.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function updateSubscription(
  id: string,
  data: Partial<NewSubscription>,
  tx?: DbExecutor,
): Promise<Subscription | null> {
  const client = tx ?? db;
  const [record] = await client
    .update(subscriptions)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(subscriptions.id, id))
    .returning();

  return record ?? null;
}

/**
 * Creates subscription event.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function createSubscriptionEvent(
  data: NewSubscriptionEvent,
  tx?: DbExecutor,
): Promise<SubscriptionEvent> {
  const client = tx ?? db;
  const [record] = await client.insert(subscriptionEvents).values(data).returning();
  if (!record) throw new Error('Failed to create subscription event');
  return record;
}

/**
 * Finds subscription events.
 * @param tenantId - Input parameter.
 */
export async function findSubscriptionEvents(tenantId: string): Promise<SubscriptionEvent[]> {
  return db
    .select()
    .from(subscriptionEvents)
    .where(eq(subscriptionEvents.tenantId, tenantId))
    .orderBy(desc(subscriptionEvents.createdAt))
    .limit(50);
}

/**
 * Lists subscriptions for platform.
 * @param options - Input parameter.
 */
export async function listSubscriptionsForPlatform(options?: ListPlatformSubscriptionsQueryDto) {
  const page = options?.page ?? 1;
  const limit = options?.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [];

  if (options?.tenantId) {
    conditions.push(eq(subscriptions.tenantId, options.tenantId));
  }
  if (options?.status && options.status !== 'ALL') {
    conditions.push(eq(subscriptions.status, options.status as Subscription['status']));
  }
  if (options?.billingInterval && options.billingInterval !== 'ALL') {
    conditions.push(eq(subscriptions.billingInterval, options.billingInterval));
  }
  if (options?.provider) {
    conditions.push(eq(subscriptions.provider, options.provider));
  }
  if (options?.periodEndBefore) {
    conditions.push(sql`${subscriptions.currentPeriodEnd} <= ${options.periodEndBefore}`);
  }
  if (options?.periodEndAfter) {
    conditions.push(sql`${subscriptions.currentPeriodEnd} >= ${options.periodEndAfter}`);
  }
  if (options?.trialEndBefore) {
    conditions.push(sql`${subscriptions.trialEndsAt} <= ${options.trialEndBefore}`);
  }
  if (options?.trialEndAfter) {
    conditions.push(sql`${subscriptions.trialEndsAt} >= ${options.trialEndAfter}`);
  }

  const baseQuery = db
    .select({
      subscription: subscriptions,
      tenant: {
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
      },
      plan: {
        id: plans.id,
        key: plans.key,
        name: plans.name,
        priceMonthlyMinor: plans.priceMonthlyMinor,
        currency: plans.currency,
      },
    })
    .from(subscriptions)
    .innerJoin(tenants, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(subscriptions.planId, plans.id));

  if (options?.planKey) {
    conditions.push(eq(plans.key, options.planKey.toUpperCase()));
  }

  if (options?.search) {
    const searchPattern = `%${options.search}%`;
    conditions.push(
      sql`(${tenants.name} ILIKE ${searchPattern} OR ${subscriptions.billingEmail} ILIKE ${searchPattern} OR ${tenants.slug} ILIKE ${searchPattern})`,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countResult] = await db
    .select({ total: count() })
    .from(subscriptions)
    .innerJoin(tenants, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(whereClause);

  const total = Number(countResult?.total ?? 0);

  const rows = await baseQuery
    .where(whereClause)
    .orderBy(desc(subscriptions.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    subscriptions: rows.map((r) => ({
      ...r.subscription,
      tenantName: r.tenant?.name,
      tenantSlug: r.tenant?.slug,
      planKey: r.plan?.key,
      planName: r.plan?.name,
      priceMonthlyMinor: r.plan?.priceMonthlyMinor,
      currency: r.plan?.currency,
    })),
    total,
    page,
    limit,
  };
}

// ==========================================
// 4. Usage & Quotas Calculation
// ==========================================

/**
 * Retrieves tenant usage.
 * @param tenantId - Input parameter.
 */
export async function getTenantUsage(tenantId: string): Promise<TenantUsage> {
  // 1. Members count (active members + pending invitations)
  const [activeMembersRow] = await db
    .select({ total: count() })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.status, 'ACTIVE')));

  const [pendingInvitesRow] = await db
    .select({ total: count() })
    .from(tenantInvitations)
    .where(and(eq(tenantInvitations.tenantId, tenantId), eq(tenantInvitations.status, 'PENDING')));

  const membersCount = Number(activeMembersRow?.total ?? 0) + Number(pendingInvitesRow?.total ?? 0);

  // 2. Storage bytes (files uploaded to this tenant)
  const [storageRow] = await db
    .select({ totalBytes: sql<number>`coalesce(sum(${files.size}), 0)::bigint` })
    .from(files)
    .where(and(eq(files.tenantId, tenantId), eq(files.status, 'UPLOADED')));

  const storageBytes = Number(storageRow?.totalBytes ?? 0);

  // 3. Custom roles count (roles owned by tenant, non-system)
  const [customRolesRow] = await db
    .select({ total: count() })
    .from(roles)
    .where(and(eq(roles.tenantId, tenantId), eq(roles.isSystem, false)));

  const customRolesCount = Number(customRolesRow?.total ?? 0);

  // 4. Any recorded metrics in tenantUsageRecords
  const recorded = await db
    .select()
    .from(tenantUsageRecords)
    .where(eq(tenantUsageRecords.tenantId, tenantId));

  const metrics: Record<string, number> = {
    'members.max': membersCount,
    'storage.gb': Math.ceil(storageBytes / (1024 * 1024 * 1024)),
    'custom_roles.max': customRolesCount,
  };

  for (const r of recorded ?? []) {
    metrics[r.entitlementKey] = r.currentUsage;
  }

  return {
    members: membersCount,
    activeMembers: Number(activeMembersRow?.total ?? 0),
    storageBytes,
    customRoles: customRolesCount,
    metrics,
  };
}

/**
 * Sets tenant usage record.
 * @param tenantId - Input parameter.
 * @param entitlementKey - Input parameter.
 * @param currentUsage - Input parameter.
 */
export async function setTenantUsageRecord(
  tenantId: string,
  entitlementKey: string,
  currentUsage: number,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(tenantUsageRecords)
    .where(
      and(
        eq(tenantUsageRecords.tenantId, tenantId),
        eq(tenantUsageRecords.entitlementKey, entitlementKey),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .update(tenantUsageRecords)
      .set({ currentUsage, lastRecordedAt: new Date() })
      .where(eq(tenantUsageRecords.id, existing.id));
  } else {
    await db.insert(tenantUsageRecords).values({
      tenantId,
      entitlementKey,
      currentUsage,
      lastRecordedAt: new Date(),
    });
  }
}

// ==========================================
// 5. Billing Webhooks Idempotency
// ==========================================

/**
 * Finds billing webhook.
 * @param provider - Input parameter.
 * @param eventId - Input parameter.
 */
export async function findBillingWebhook(
  provider: string,
  eventId: string,
): Promise<BillingWebhook | null> {
  const [record] = await db
    .select()
    .from(billingWebhooks)
    .where(and(eq(billingWebhooks.provider, provider), eq(billingWebhooks.eventId, eventId)))
    .limit(1);
  return record ?? null;
}

/**
 * Creates billing webhook.
 * @param data - Input parameter.
 */
export async function createBillingWebhook(data: NewBillingWebhook): Promise<BillingWebhook> {
  const [record] = await db.insert(billingWebhooks).values(data).returning();
  return record!;
}

/**
 * Records webhook received.
 * @param data - Input parameter.
 */
export async function recordWebhookReceived(data: {
  provider: string;
  eventId: string;
  eventType: string;
  payload: unknown;
}): Promise<BillingWebhook | null> {
  const [record] = await db
    .insert(billingWebhooks)
    .values({
      provider: data.provider,
      eventId: data.eventId,
      eventType: data.eventType,
      payload: data.payload,
      status: 'RECEIVED',
    })
    .onConflictDoNothing({ target: [billingWebhooks.provider, billingWebhooks.eventId] })
    .returning();

  return record ?? null;
}

/**
 * Updates billing webhook status.
 * @param id - Input parameter.
 * @param status - Input parameter.
 * @param errorMessage - Input parameter.
 */
export async function updateBillingWebhookStatus(
  id: string,
  status: string,
  errorMessage?: string | null,
): Promise<void> {
  await db
    .update(billingWebhooks)
    .set({
      status,
      errorMessage: errorMessage ?? null,
      processedAt: new Date(),
    })
    .where(eq(billingWebhooks.id, id));
}

/**
 * Finds subscription by provider id.
 * @param providerSubscriptionId - Input parameter.
 */
export async function findSubscriptionByProviderId(
  providerSubscriptionId: string,
): Promise<Subscription | null> {
  const [record] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.providerSubscriptionId, providerSubscriptionId))
    .limit(1);
  return record ?? null;
}

// ==========================================
// 6. Invoices Repository Operations
// ==========================================

/**
 * Handles generate invoice number.
 * @param year - Input parameter.
 * @param tx - Input parameter.
 */
export async function generateInvoiceNumber(
  year: number = new Date().getFullYear(),
  tx?: DbExecutor,
): Promise<{ year: number; seq: number; invoiceNumber: string }> {
  const client = tx ?? db;
  const [row] = await client
    .insert(invoiceSequences)
    .values({ year, nextSeq: 2 })
    .onConflictDoUpdate({
      target: invoiceSequences.year,
      set: { nextSeq: sql`${invoiceSequences.nextSeq} + 1` },
    })
    .returning({ nextSeq: invoiceSequences.nextSeq });

  const seq = (row?.nextSeq ?? 2) - 1;
  const sequenceStr = seq.toString().padStart(5, '0');
  return {
    year,
    seq,
    invoiceNumber: `INV-${year}-${sequenceStr}`,
  };
}

/**
 * Creates invoice.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function createInvoice(
  data: Omit<NewInvoice, 'id' | 'invoiceNumber' | 'totalCents' | 'createdAt' | 'updatedAt'> & {
    invoiceNumber?: string;
  },
  tx?: DbExecutor,
): Promise<Invoice> {
  const client = tx ?? db;
  const currentYear = new Date().getFullYear();
  let invoiceNumber = data.invoiceNumber;
  let invoiceYear = data.invoiceYear ?? currentYear;
  let invoiceSeq = data.invoiceSeq;

  if (!invoiceNumber) {
    const generated = await generateInvoiceNumber(invoiceYear, client);
    invoiceNumber = generated.invoiceNumber;
    invoiceYear = generated.year;
    invoiceSeq = generated.seq;
  }

  const amountCents = Number(data.amountCents ?? 0);
  const taxCents = Number(data.taxCents ?? 0);
  const totalCents = amountCents + taxCents;

  const [record] = await client
    .insert(invoices)
    .values({
      ...data,
      invoiceNumber,
      invoiceYear,
      invoiceSeq,
      totalCents,
    })
    .returning();

  if (!record) throw new Error('Failed to create invoice record');
  return record;
}

/**
 * Finds invoice by id.
 * @param id - Input parameter.
 */
export async function findInvoiceById(id: string): Promise<InvoiceWithDetails | null> {
  const [row] = await db
    .select({
      invoice: invoices,
      tenantName: tenants.name,
      planName: plans.name,
    })
    .from(invoices)
    .innerJoin(tenants, eq(invoices.tenantId, tenants.id))
    .leftJoin(plans, eq(invoices.planId, plans.id))
    .where(eq(invoices.id, id))
    .limit(1);

  if (!row) return null;

  return {
    ...row.invoice,
    tenantName: row.tenantName,
    planName: row.planName,
  };
}

/**
 * Finds invoices by tenant id.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function findInvoicesByTenantId(
  tenantId: string,
  options?: {
    page?: number;
    limit?: number;
    status?: 'DRAFT' | 'OPEN' | 'PAID' | 'VOID' | 'UNCOLLECTABLE';
  },
): Promise<{ items: Invoice[]; total: number; page: number; limit: number }> {
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
  const offset = (page - 1) * limit;

  const policyWhere = await resourcePolicyWhere(tenantId, 'billing', getTableColumns(invoices));
  const conditions = [eq(invoices.tenantId, tenantId)];
  if (policyWhere) conditions.push(policyWhere);
  if (options?.status) {
    conditions.push(eq(invoices.status, options.status));
  }
  const where = and(...conditions);

  const [countRes] = await db.select({ total: count() }).from(invoices).where(where);
  const items = await db
    .select()
    .from(invoices)
    .where(where)
    .orderBy(desc(invoices.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items: items ?? [],
    total: Number(countRes?.total ?? 0),
    page,
    limit,
  };
}

/**
 * Lists invoices for platform.
 * @param options - Input parameter.
 */
export async function listInvoicesForPlatform(options?: {
  page?: number;
  limit?: number;
  tenantId?: string;
  status?: 'DRAFT' | 'OPEN' | 'PAID' | 'VOID' | 'UNCOLLECTABLE';
}): Promise<{ items: InvoiceWithDetails[]; total: number; page: number; limit: number }> {
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
  const offset = (page - 1) * limit;

  const conditions = [];
  if (options?.tenantId) conditions.push(eq(invoices.tenantId, options.tenantId));
  if (options?.status) conditions.push(eq(invoices.status, options.status));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRes] = await db.select({ total: count() }).from(invoices).where(where);
  const rows = await db
    .select({
      invoice: invoices,
      tenantName: tenants.name,
      planName: plans.name,
    })
    .from(invoices)
    .innerJoin(tenants, eq(invoices.tenantId, tenants.id))
    .leftJoin(plans, eq(invoices.planId, plans.id))
    .where(where)
    .orderBy(desc(invoices.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items: (rows ?? []).map((r) => ({
      ...r.invoice,
      tenantName: r.tenantName,
      planName: r.planName,
    })),
    total: Number(countRes?.total ?? 0),
    page,
    limit,
  };
}

/**
 * Updates invoice status.
 * @param id - Input parameter.
 * @param status - Input parameter.
 * @param paidAt - Input parameter.
 */
export async function updateInvoiceStatus(
  id: string,
  status: 'DRAFT' | 'OPEN' | 'PAID' | 'VOID' | 'UNCOLLECTABLE',
  paidAt?: Date,
): Promise<Invoice | null> {
  const [record] = await db
    .update(invoices)
    .set({
      status,
      paidAt: paidAt ?? (status === 'PAID' ? new Date() : null),
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, id))
    .returning();

  return record ?? null;
}

// ==========================================
// 7. Payments Repository Operations
// ==========================================

/**
 * Creates payment.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function createPayment(data: NewPayment, tx?: DbExecutor): Promise<Payment> {
  const client = tx ?? db;
  const [record] = await client.insert(payments).values(data).returning();
  if (!record) throw new Error('Failed to create payment record');
  return record;
}

/**
 * Upserts payment.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function upsertPayment(data: NewPayment, tx?: DbExecutor): Promise<Payment> {
  const client = tx ?? db;
  if (!data.providerPaymentId) {
    return createPayment(data, client);
  }

  const [record] = await client
    .insert(payments)
    .values(data)
    .onConflictDoUpdate({
      target: payments.providerPaymentId,
      set: {
        status: data.status,
        amountMinor: data.amountMinor,
        currency: data.currency,
        paymentMethod: data.paymentMethod,
        providerSignature: data.providerSignature,
        paidAt: data.paidAt,
        metadata: data.metadata,
        updatedAt: new Date(),
      },
    })
    .returning();

  if (!record) throw new Error('Failed to upsert payment record');
  return record;
}

/**
 * Finds payment by id.
 * @param id - Input parameter.
 */
export async function findPaymentById(id: string): Promise<Payment | null> {
  const [record] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
  return record ?? null;
}

/**
 * Finds payment by order id.
 * @param orderId - Input parameter.
 */
export async function findPaymentByOrderId(orderId: string): Promise<Payment | null> {
  const [record] = await db
    .select()
    .from(payments)
    .where(eq(payments.providerOrderId, orderId))
    .limit(1);
  return record ?? null;
}

/**
 * Finds payment by payment id.
 * @param paymentId - Input parameter.
 */
export async function findPaymentByPaymentId(paymentId: string): Promise<Payment | null> {
  const [record] = await db
    .select()
    .from(payments)
    .where(eq(payments.providerPaymentId, paymentId))
    .limit(1);
  return record ?? null;
}

/**
 * Updates payment.
 * @param id - Input parameter.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function updatePayment(
  id: string,
  data: Partial<NewPayment>,
  tx?: DbExecutor,
): Promise<Payment | null> {
  const client = tx ?? db;
  const [record] = await client
    .update(payments)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(payments.id, id))
    .returning();
  return record ?? null;
}

/**
 * Finds recent created payment.
 * @param tenantId - Input parameter.
 * @param planKey - Input parameter.
 * @param billingInterval - Input parameter.
 * @param maxAgeMs - Input parameter.
 */
export async function findRecentCreatedPayment(
  tenantId: string,
  planKey: string,
  billingInterval: string,
  maxAgeMs = 15 * 60 * 1000,
): Promise<Payment | null> {
  const cutoff = new Date(Date.now() - maxAgeMs);
  const rows = await db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.tenantId, tenantId),
        eq(payments.status, 'CREATED'),
        isNotNull(payments.providerOrderId),
        gt(payments.createdAt, cutoff),
      ),
    )
    .orderBy(desc(payments.createdAt))
    .limit(5);

  const matched = rows.find((p) => {
    const meta = (p.metadata ?? {}) as Record<string, string | undefined>;
    return (
      (meta.planKey ?? '').toUpperCase() === planKey.toUpperCase() &&
      (meta.billingInterval ?? '').toUpperCase() === billingInterval.toUpperCase()
    );
  });

  return matched ?? null;
}

/**
 * Handles expire stale created payments.
 * @param maxAgeMs - Input parameter.
 */
export async function expireStaleCreatedPayments(maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
  const cutoff = new Date(Date.now() - maxAgeMs);
  const rows = await db
    .update(payments)
    .set({
      status: 'FAILED',
      failureCode: 'EXPIRED',
      failureDescription: 'Payment checkout order expired after 24 hours',
      updatedAt: new Date(),
    })
    .where(and(eq(payments.status, 'CREATED'), lt(payments.createdAt, cutoff)))
    .returning({ id: payments.id });

  return rows.length;
}

/**
 * Finds payments by tenant id.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function findPaymentsByTenantId(
  tenantId: string,
  options?: Partial<ListPaymentsQueryDto>,
): Promise<{ items: Payment[]; total: number; page: number; limit: number }> {
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
  const offset = (page - 1) * limit;

  const policyWhere = await resourcePolicyWhere(tenantId, 'billing', getTableColumns(payments));
  const conditions = [eq(payments.tenantId, tenantId)];
  if (policyWhere) conditions.push(policyWhere);
  if (options?.status) {
    conditions.push(eq(payments.status, options.status));
  }
  const where = and(...conditions);

  const [countRes] = await db.select({ total: count() }).from(payments).where(where);
  const items = await db
    .select()
    .from(payments)
    .where(where)
    .orderBy(desc(payments.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items: items ?? [],
    total: Number(countRes?.total ?? 0),
    page,
    limit,
  };
}

/**
 * Lists payments for platform.
 * @param options - Input parameter.
 */
export async function listPaymentsForPlatform(options?: Partial<ListPlatformPaymentsQueryDto>) {
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
  const offset = (page - 1) * limit;

  const conditions = [];
  if (options?.tenantId) conditions.push(eq(payments.tenantId, options.tenantId));
  if (options?.status) conditions.push(eq(payments.status, options.status));
  if (options?.providerOrderId)
    conditions.push(eq(payments.providerOrderId, options.providerOrderId));
  if (options?.providerPaymentId)
    conditions.push(eq(payments.providerPaymentId, options.providerPaymentId));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRes] = await db.select({ total: count() }).from(payments).where(where);
  const rows = await db
    .select({
      payment: payments,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
    })
    .from(payments)
    .innerJoin(tenants, eq(payments.tenantId, tenants.id))
    .where(where)
    .orderBy(desc(payments.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items: (rows ?? []).map((r) => ({
      ...r.payment,
      tenantName: r.tenantName,
      tenantSlug: r.tenantSlug,
    })),
    total: Number(countRes?.total ?? 0),
    page,
    limit,
  };
}

// ==========================================
// 8. Refunds Repository Operations
// ==========================================

/**
 * Creates refund.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function createRefund(data: NewRefund, tx?: DbExecutor): Promise<Refund> {
  const client = tx ?? db;
  const requestedByStaffId = await resolveActorStaffId(data.requestedBy, client);
  const [record] = await client
    .insert(refunds)
    .values({ ...data, requestedByStaffId })
    .returning();
  if (!record) throw new Error('Failed to create refund record');
  return record;
}

/**
 * Finds refund by id.
 * @param id - Input parameter.
 * @param tx - Input parameter.
 */
export async function findRefundById(id: string, tx?: DbExecutor): Promise<Refund | null> {
  const client = tx ?? db;
  const [record] = await client.select().from(refunds).where(eq(refunds.id, id)).limit(1);
  return record ?? null;
}

/**
 * Finds refund by provider refund id.
 * @param providerRefundId - Input parameter.
 * @param tx - Input parameter.
 */
export async function findRefundByProviderRefundId(
  providerRefundId: string,
  tx?: DbExecutor,
): Promise<Refund | null> {
  const client = tx ?? db;
  const [record] = await client
    .select()
    .from(refunds)
    .where(eq(refunds.providerRefundId, providerRefundId))
    .limit(1);
  return record ?? null;
}

/**
 * Finds refunds by payment id.
 * @param paymentId - Input parameter.
 * @param tx - Input parameter.
 */
export async function findRefundsByPaymentId(
  paymentId: string,
  tx?: DbExecutor,
): Promise<Refund[]> {
  const client = tx ?? db;
  return client
    .select()
    .from(refunds)
    .where(eq(refunds.paymentId, paymentId))
    .orderBy(desc(refunds.createdAt));
}

/**
 * Finds refunds by tenant id.
 * @param tenantId - Input parameter.
 * @param tx - Input parameter.
 */
export async function findRefundsByTenantId(tenantId: string, tx?: DbExecutor): Promise<Refund[]> {
  const client = tx ?? db;
  return client
    .select()
    .from(refunds)
    .where(eq(refunds.tenantId, tenantId))
    .orderBy(desc(refunds.createdAt));
}

/**
 * Updates refund.
 * @param id - Input parameter.
 * @param data - Input parameter.
 * @param tx - Input parameter.
 */
export async function updateRefund(
  id: string,
  data: Partial<NewRefund>,
  tx?: DbExecutor,
): Promise<Refund | null> {
  const client = tx ?? db;
  const [record] = await client
    .update(refunds)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(refunds.id, id))
    .returning();
  return record ?? null;
}

// ==========================================
// 9. Subscription Changes Repository Operations
// ==========================================

/**
 * Creates subscription change.
 * @param data - Input parameter.
 * @param actor - Input parameter.
 */
export async function createSubscriptionChange(
  data: NewSubscriptionChange,
  actor?: { type: 'USER' | 'STAFF'; id: string },
): Promise<SubscriptionChange> {
  const requestedByMemberId =
    actor?.type === 'USER' ? await resolveActorMemberId(data.tenantId, actor.id, db) : null;
  const requestedByStaffId =
    actor?.type === 'STAFF' ? await resolveActorStaffId(actor.id, db) : null;
  const [record] = await db
    .insert(subscriptionChanges)
    .values({
      ...data,
      requestedBy: actor?.id ?? data.requestedBy,
      requestedByMemberId,
      requestedByStaffId,
    })
    .returning();
  if (!record) throw new Error('Failed to create subscription change record');
  return record;
}

/**
 * Finds subscription changes by tenant.
 * @param tenantId - Input parameter.
 */
export async function findSubscriptionChangesByTenant(
  tenantId: string,
): Promise<SubscriptionChange[]> {
  return db
    .select()
    .from(subscriptionChanges)
    .where(eq(subscriptionChanges.tenantId, tenantId))
    .orderBy(desc(subscriptionChanges.createdAt));
}

export const billingRepo = {
  findPlanByKey,
  findPlanById,
  findActivePublicPlans,
  findAllPlans,
  getPlanModuleKeys,
  createPlan,
  updatePlan,
  findEntitlementDefinitions,
  findPlanEntitlements,
  setPlanEntitlements,
  findTenantEntitlementOverrides,
  setTenantEntitlementOverride,
  removeTenantEntitlementOverride,
  findTenantSubscription,
  findTenantSubscriptionWithPlan,
  createSubscription,
  updateSubscription,
  createSubscriptionEvent,
  findSubscriptionEvents,
  listSubscriptionsForPlatform,
  getTenantUsage,
  setTenantUsageRecord,
  findBillingWebhook,
  createBillingWebhook,
  recordWebhookReceived,
  updateBillingWebhookStatus,
  findSubscriptionByProviderId,
  generateInvoiceNumber,
  createInvoice,
  findInvoiceById,
  findInvoicesByTenantId,
  listInvoicesForPlatform,
  updateInvoiceStatus,
  createPayment,
  upsertPayment,
  findRecentCreatedPayment,
  expireStaleCreatedPayments,
  findPaymentById,
  findPaymentByOrderId,
  findPaymentByPaymentId,
  updatePayment,
  findPaymentsByTenantId,
  listPaymentsForPlatform,
  createRefund,
  findRefundById,
  findRefundByProviderRefundId,
  findRefundsByPaymentId,
  findRefundsByTenantId,
  updateRefund,
  createSubscriptionChange,
  findSubscriptionChangesByTenant,
};
