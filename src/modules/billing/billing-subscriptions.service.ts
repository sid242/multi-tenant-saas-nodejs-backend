import { and, eq, isNull, lt, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import { logger } from '@/config/logger';
import {
  plans,
  platformAuditLogs,
  roles,
  staffNotifications,
  subscriptionEvents,
  subscriptions,
  tenantMemberRoles,
  tenantMembers,
  tenants,
} from '@/db/schema';
import { AppError } from '@/lib/errors';
import { notify } from '@/modules/notifications/notifications.service';
import * as platformRepo from '@/modules/platform/platform.repository';

import {
  getTenantEntitlements,
  invalidateTenantBillingCache,
  onPlanChanged,
} from './billing-plans-entitlements.service';
import {
  assignSubscriptionDto,
  updateSubscriptionDto,
  type AssignSubscriptionDto,
  type CancelSubscriptionDto,
  type ListPlatformSubscriptionsQueryDto,
  type SubscriptionChangeRequestDto,
  type UpdateSubscriptionDto,
} from './billing.dto';
import { billingRepo } from './billing.repository';
import { DEFAULT_PLAN_KEY } from './plans.defaults';
import { razorpayGateway } from './providers/razorpay';

async function assertNoActiveProviderSubscription(
  subscription: Awaited<ReturnType<typeof billingRepo.findTenantSubscription>>,
  cancellation?: 'AT_PERIOD_END' | 'IMMEDIATELY',
) {
  if (
    subscription?.provider === 'razorpay' &&
    subscription?.providerSubscriptionId &&
    ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(subscription.status)
  ) {
    if (cancellation) {
      await razorpayGateway.cancelRazorpaySubscription(
        subscription.providerSubscriptionId,
        cancellation === 'AT_PERIOD_END',
      );
      return;
    }
    throw new AppError(
      409,
      'Cancel the active paid subscription before assigning a plan.',
      'PAID_SUBSCRIPTION_ACTIVE',
    );
  }
}

// ==========================================
// 4. Subscription Management (Platform & Tenant)
// ==========================================

/**
 * Lists platform subscriptions.
 */
export async function listPlatformSubscriptions(query?: ListPlatformSubscriptionsQueryDto) {
  return billingRepo.listSubscriptionsForPlatform(query);
}

/**
 * Retrieves platform tenant subscription.
 */
export async function getPlatformTenantSubscription(tenantId: string) {
  const sub = await billingRepo.findTenantSubscriptionWithPlan(tenantId);
  const entitlements = await getTenantEntitlements(tenantId);
  const usage = await billingRepo.getTenantUsage(tenantId);
  const events = await billingRepo.findSubscriptionEvents(tenantId);
  const overrides = await billingRepo.findTenantEntitlementOverrides(tenantId);

  return {
    subscription: sub,
    entitlements,
    usage,
    events,
    overrides,
  };
}

/**
 * Assigns subscription.
 */
export async function assignSubscription(
  actorStaffId: string,
  dto: AssignSubscriptionDto,
  requestId?: string,
) {
  dto = assignSubscriptionDto.parse(dto);
  const targetPlan = await billingRepo.findPlanByKey(dto.planKey);
  if (!targetPlan) throw AppError.notFound(`Target plan "${dto.planKey}" not found`);
  if (!targetPlan.isActive) throw AppError.badRequest('Target plan is inactive');

  const { fromPlanId } = await db.transaction(async (tx) => {
    const [tenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, dto.tenantId))
      .for('update');
    if (!tenant) throw AppError.notFound('Workspace not found');
    let sub = await billingRepo.findTenantSubscription(dto.tenantId, tx);
    const fromPlanId = sub?.planId;
    const staff = await platformRepo.findStaffById(actorStaffId);
    const permissions = staff
      ? await platformRepo.getEffectiveStaffPermissionKeys(staff.id, staff.roleId)
      : [];
    if (
      !staff ||
      (staff.roleKey !== 'SUPER_ADMIN' &&
        !permissions.includes('*') &&
        !permissions.includes('billing:grant_plan'))
    ) {
      throw new AppError(403, 'Plan grant permission required', 'PERMISSION_DENIED');
    }
    const maxMembers = (targetPlan.limits as { maxMembers?: number | null } | null)?.maxMembers;
    if (maxMembers != null && dto.seatCount > maxMembers)
      throw AppError.badRequest('Seat count exceeds plan capacity');
    await assertNoActiveProviderSubscription(sub, dto.cancelProviderSubscription);

    const currentPeriodStart = dto.startDate ?? new Date();
    const trialEndsAt =
      dto.grantType === 'TRIAL'
        ? (dto.endsAt ?? new Date(Date.now() + (targetPlan.trialDays ?? 14) * 86400000))
        : null;
    const status = dto.grantType === 'TRIAL' ? 'TRIALING' : 'ACTIVE';
    const grantFields = {
      isComplimentary: dto.grantType !== 'TRIAL',
      grantReason: dto.reason ?? null,
      grantedByStaffId: actorStaffId,
      currentPeriodEnd: dto.grantType === 'PERMANENT' ? null : (dto.endsAt ?? trialEndsAt),
      cancelAtPeriodEnd: false,
    };

    if (!sub) {
      sub = await billingRepo.createSubscription(
        {
          tenantId: dto.tenantId,
          ...grantFields,
          planId: targetPlan.id,
          status,
          currentPeriodStart,
          trialEndsAt,
          billingInterval: dto.billingInterval ?? 'MONTHLY',
          billingEmail: dto.billingEmail,
          seatCount: dto.seatCount ?? 1,
          internalNotes: dto.internalNotes,
          provider: 'manual',
        },
        tx,
      );
    } else {
      sub = await billingRepo.updateSubscription(
        sub.id,
        {
          ...grantFields,
          planId: targetPlan.id,
          status,
          provider: 'manual',
          providerSubscriptionId: null,
          currentPeriodStart,
          trialEndsAt,
          billingInterval: dto.billingInterval ?? sub.billingInterval,
          billingEmail: dto.billingEmail ?? sub.billingEmail,
          seatCount: dto.seatCount ?? sub.seatCount,
          internalNotes: dto.internalNotes ?? sub.internalNotes,
        },
        tx,
      );
    }

    await tx
      .update(tenants)
      .set({ plan: targetPlan.key, updatedAt: new Date() })
      .where(eq(tenants.id, dto.tenantId));

    await billingRepo.createSubscriptionEvent(
      {
        subscriptionId:
          sub?.id ??
          (() => {
            throw AppError.internal('Grant subscription missing');
          })(),
        tenantId: dto.tenantId,
        type: 'GRANTED',
        fromPlanId,
        toPlanId: targetPlan.id,
        actorType: 'PLATFORM_STAFF',
        actorId: actorStaffId,
        metadata: { dto },
      },
      tx,
    );

    await tx.insert(platformAuditLogs).values({
      actorStaffId,
      action: 'tenant.subscription_assigned',
      targetType: 'tenant',
      targetId: dto.tenantId,
      tenantId: dto.tenantId,
      metadata: { planKey: targetPlan.key, dto },
      requestId,
    });

    return { fromPlanId };
  });
  const oldPlan = fromPlanId ? await billingRepo.findPlanById(fromPlanId) : null;
  if (oldPlan && oldPlan.key !== targetPlan.key) {
    await onPlanChanged(dto.tenantId, oldPlan.key, targetPlan.key);
  } else {
    await invalidateTenantBillingCache(dto.tenantId);
  }

  await notifyGrantOwners(
    dto.tenantId,
    'grant.created',
    'Subscription plan granted',
    'A subscription plan was granted to your workspace. / आपके वर्कस्पेस को सदस्यता योजना प्रदान की गई है।',
  );
  return billingRepo.findTenantSubscriptionWithPlan(dto.tenantId);
}

/**
 * Updates platform tenant subscription.
 */
export async function updatePlatformTenantSubscription(
  actorStaffId: string,
  tenantId: string,
  dto: UpdateSubscriptionDto,
  requestId?: string,
) {
  dto = updateSubscriptionDto.parse(dto);
  if (dto.planKey || dto.billingInterval === 'LIFETIME')
    throw AppError.badRequest('Use the audited plan grant workflow to change plans');
  let sub = await billingRepo.findTenantSubscription(tenantId);
  if (dto.planKey || dto.status || dto.billingInterval)
    await assertNoActiveProviderSubscription(sub);
  if (
    sub?.provider === 'manual' &&
    (dto.currentPeriodEnd !== undefined || dto.status === 'ACTIVE' || dto.status === 'TRIALING')
  )
    throw AppError.badRequest('Use the audited grant workflow to activate or extend manual plans');
  if (
    sub?.isComplimentary &&
    (dto.currentPeriodEnd !== undefined ||
      dto.status !== undefined ||
      dto.trialEndsAt !== undefined)
  )
    throw AppError.badRequest('Use the plan grant workflow to change a grant');
  let targetPlanId = sub?.planId;
  const fromPlanId = sub?.planId;

  if (dto.planKey) {
    const targetPlan = await billingRepo.findPlanByKey(dto.planKey);
    if (!targetPlan) throw AppError.notFound(`Target plan "${dto.planKey}" not found`);
    targetPlanId = targetPlan.id;
  }

  if (!sub) {
    if (!targetPlanId) {
      const freePlan = await billingRepo.findPlanByKey(DEFAULT_PLAN_KEY);
      targetPlanId = freePlan!.id;
    }
    sub = await billingRepo.createSubscription({
      tenantId,
      planId: targetPlanId,
      status:
        (dto.status as Parameters<typeof billingRepo.createSubscription>[0]['status']) ?? 'ACTIVE',
      currentPeriodStart: dto.currentPeriodStart ?? new Date(),
      currentPeriodEnd: dto.currentPeriodEnd,
      trialEndsAt: dto.trialEndsAt,
      cancelAtPeriodEnd: dto.cancelAtPeriodEnd ?? false,
      billingEmail: dto.billingEmail,
      billingInterval: dto.billingInterval ?? 'MONTHLY',
      seatCount: dto.seatCount ?? 1,
      internalNotes: dto.internalNotes,
      provider: 'manual',
    });
  } else {
    sub = await billingRepo.updateSubscription(sub.id, {
      ...(targetPlanId ? { planId: targetPlanId } : {}),
      ...(dto.status
        ? { status: dto.status as Parameters<typeof billingRepo.createSubscription>[0]['status'] }
        : {}),
      ...(dto.currentPeriodStart ? { currentPeriodStart: dto.currentPeriodStart } : {}),
      ...(dto.currentPeriodEnd !== undefined ? { currentPeriodEnd: dto.currentPeriodEnd } : {}),
      ...(dto.trialEndsAt !== undefined ? { trialEndsAt: dto.trialEndsAt } : {}),
      ...(dto.cancelAtPeriodEnd !== undefined ? { cancelAtPeriodEnd: dto.cancelAtPeriodEnd } : {}),
      ...(dto.billingEmail !== undefined ? { billingEmail: dto.billingEmail } : {}),
      ...(dto.billingInterval ? { billingInterval: dto.billingInterval } : {}),
      ...(dto.seatCount ? { seatCount: dto.seatCount } : {}),
      ...(dto.internalNotes !== undefined ? { internalNotes: dto.internalNotes } : {}),
    });
  }

  const oldPlan = fromPlanId ? await billingRepo.findPlanById(fromPlanId) : null;
  const newPlan = targetPlanId ? await billingRepo.findPlanById(targetPlanId) : null;

  if (newPlan) {
    await db
      .update(tenants)
      .set({ plan: newPlan.key, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId));
  }

  await billingRepo.createSubscriptionEvent({
    subscriptionId: sub!.id,
    tenantId,
    type: 'UPDATED',
    fromPlanId,
    toPlanId: targetPlanId,
    actorType: 'PLATFORM_STAFF',
    actorId: actorStaffId,
    metadata: { dto },
  });

  await platformRepo.logPlatformAction({
    actorStaffId,
    action: 'tenant.subscription_updated',
    targetType: 'tenant',
    targetId: tenantId,
    tenantId,
    metadata: { dto },
    requestId,
  });

  if (oldPlan && newPlan && oldPlan.key !== newPlan.key) {
    await onPlanChanged(tenantId, oldPlan.key, newPlan.key);
  } else {
    await invalidateTenantBillingCache(tenantId);
  }

  return billingRepo.findTenantSubscriptionWithPlan(tenantId);
}

/**
 * Retrieves tenant billing overview.
 */
export async function getTenantBillingOverview(tenantId: string) {
  const sub = await billingRepo.findTenantSubscriptionWithPlan(tenantId);
  const entitlements = await getTenantEntitlements(tenantId);
  const usage = await billingRepo.getTenantUsage(tenantId);
  const events = await billingRepo.findSubscriptionEvents(tenantId);
  const maxMembers = entitlements.limits.maxMembers;

  return {
    subscription: sub,
    plan: {
      key: entitlements.planKey,
      name: entitlements.planName,
      limits: entitlements.limits,
      effectiveModules: entitlements.effectiveModules,
    },
    usage: {
      ...usage,
      activeMembers: usage.activeMembers ?? usage.members,
      maxMembers,
      remainingSeats: maxMembers === null ? null : Math.max(0, maxMembers - usage.members),
    },
    limits: entitlements.limits,
    entitlements: entitlements.entitlements,
    recentEvents: events.slice(0, 5),
  };
}

/**
 * Requests subscription change.
 */
export async function requestSubscriptionChange(
  tenantId: string,
  actorUserId: string,
  dto: SubscriptionChangeRequestDto,
) {
  const sub = await billingRepo.findTenantSubscription(tenantId);
  if (!sub) throw AppError.notFound('Tenant subscription not found');

  const targetPlan = await billingRepo.findPlanByKey(dto.targetPlanKey);
  if (!targetPlan) throw AppError.notFound(`Target plan "${dto.targetPlanKey}" not found`);

  const event = await billingRepo.createSubscriptionEvent({
    subscriptionId: sub.id,
    tenantId,
    type: 'CHANGE_REQUESTED',
    fromPlanId: sub.planId,
    toPlanId: targetPlan.id,
    actorType: 'USER',
    actorId: actorUserId,
    metadata: {
      targetPlanKey: dto.targetPlanKey,
      reason: dto.reason,
      requestedAt: new Date().toISOString(),
    },
  });

  return {
    success: true,
    message:
      'Subscription change request submitted successfully. Our operations team has been notified.',
    event,
  };
}

/**
 * Assigns initial subscription.
 */
export async function assignInitialSubscription(tenantId: string, planKey = DEFAULT_PLAN_KEY) {
  const plan = await billingRepo.findPlanByKey(planKey);
  if (!plan) return null;
  const trialEndsAt = new Date(Date.now() + (plan.trialDays ?? 14) * 86400000);
  return billingRepo.createSubscription({
    tenantId,
    planId: plan.id,
    status: 'TRIALING',
    trialEndsAt,
    currentPeriodStart: new Date(),
    currentPeriodEnd: trialEndsAt,
    provider: 'manual',
  });
}

/**
 * Cancels tenant subscription.
 */
export async function cancelTenantSubscription(
  tenantId: string,
  actorUserId: string,
  dto: CancelSubscriptionDto,
) {
  const sub = await billingRepo.findTenantSubscription(tenantId);
  if (!sub) throw AppError.notFound('No active subscription found for this workspace');

  if (sub.provider === 'razorpay' && sub.providerSubscriptionId) {
    await razorpayGateway.cancelRazorpaySubscription(sub.providerSubscriptionId, !dto.immediately);
  }

  const oldPlan = await billingRepo.findPlanById(sub.planId);
  const freePlan = dto.immediately ? await billingRepo.findPlanByKey(DEFAULT_PLAN_KEY) : null;

  const updated = await billingRepo.updateSubscription(sub.id, {
    status: dto.immediately ? (freePlan ? 'ACTIVE' : 'CANCELED') : sub.status,
    cancelAtPeriodEnd: !dto.immediately,
    ...(dto.immediately && freePlan
      ? {
          planId: freePlan.id,
          provider: 'manual',
          providerSubscriptionId: null,
          canceledAt: new Date(),
          cancelReason: dto.reason,
        }
      : {}),
  });

  await billingRepo.createSubscriptionEvent({
    subscriptionId: sub.id,
    tenantId,
    type: 'CANCELED',
    fromPlanId: sub.planId,
    toPlanId: dto.immediately && freePlan ? freePlan.id : sub.planId,
    actorType: 'USER',
    actorId: actorUserId,
    metadata: {
      immediately: dto.immediately,
      reason: dto.reason,
      cancelledAt: new Date().toISOString(),
    },
  });

  if (dto.immediately && freePlan && oldPlan && oldPlan.key !== freePlan.key) {
    await onPlanChanged(tenantId, oldPlan.key, freePlan.key);
  } else {
    await invalidateTenantBillingCache(tenantId);
  }

  return {
    success: true,
    immediately: dto.immediately,
    cancelAtPeriodEnd: !dto.immediately,
    subscription: updated,
  };
}

/** Only explicitly marked grants expire; unreviewed legacy grants are untouched. */
export async function expireComplimentarySubscriptions(now = new Date()) {
  const expired = await db.transaction(async (tx) => {
    const [free] = await tx.select().from(plans).where(eq(plans.key, DEFAULT_PLAN_KEY));
    if (!free) throw AppError.internal('Default plan is missing');
    const candidates = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.status, 'ACTIVE'),
          eq(subscriptions.provider, 'manual'),
          eq(subscriptions.isComplimentary, true),
          lt(subscriptions.currentPeriodEnd, now),
        ),
      )
      .for('update', { skipLocked: true });
    for (const subscription of candidates) {
      await tx
        .update(subscriptions)
        .set({
          planId: free.id,
          isComplimentary: false,
          currentPeriodEnd: null,
          currentPeriodStart: now,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, subscription.id));
      await tx
        .update(tenants)
        .set({ plan: free.key, updatedAt: now })
        .where(eq(tenants.id, subscription.tenantId));
      await tx.insert(subscriptionEvents).values({
        subscriptionId: subscription.id,
        tenantId: subscription.tenantId,
        type: 'GRANT_EXPIRED',
        fromPlanId: subscription.planId,
        toPlanId: free.id,
        actorType: 'SYSTEM',
        actorId: 'grant-expiry',
        metadata: { grantReason: subscription.grantReason },
      });
    }
    return candidates;
  });
  for (const subscription of expired) {
    const old = await billingRepo.findPlanById(subscription.planId);
    await onPlanChanged(subscription.tenantId, old?.key ?? DEFAULT_PLAN_KEY, DEFAULT_PLAN_KEY);
    await notifyGrantOwners(
      subscription.tenantId,
      'grant.expired',
      'Complimentary plan ended',
      'Your complimentary plan has ended. Contact sales to continue. / आपकी मानार्थ योजना समाप्त हो गई है।',
    );
  }
  return expired.length;
}

async function notifyGrantOwners(
  tenantId: string,
  type: string,
  title: string,
  body: string,
  dedupeKey?: string,
) {
  const owners = await db
    .selectDistinct({ userId: tenantMembers.userId, memberId: tenantMembers.id })
    .from(tenantMembers)
    .innerJoin(
      tenantMemberRoles,
      and(
        eq(tenantMemberRoles.memberId, tenantMembers.id),
        eq(tenantMemberRoles.tenantId, tenantMembers.tenantId),
      ),
    )
    .innerJoin(roles, eq(roles.id, tenantMemberRoles.roleId))
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.status, 'ACTIVE'),
        isNull(tenantMembers.deletedAt),
        eq(roles.code, 'OWNER'),
        eq(roles.isActive, true),
        sql`(${tenantMemberRoles.validFrom} IS NULL OR ${tenantMemberRoles.validFrom} <= now())`,
        sql`(${tenantMemberRoles.validTo} IS NULL OR ${tenantMemberRoles.validTo} > now())`,
      ),
    );
  await notify({ tenantId, recipients: owners, type, title, body, dedupeKey });
}

/** Notification dedupe keys and staff row locks make repeated daily runs safe. */
export async function remindComplimentarySubscriptions(now = new Date()) {
  const candidates = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.status, 'ACTIVE'),
        eq(subscriptions.provider, 'manual'),
        eq(subscriptions.isComplimentary, true),
        sql`${subscriptions.currentPeriodEnd} > ${now}`,
        sql`${subscriptions.currentPeriodEnd} <= ${new Date(now.getTime() + 7 * 86400000)}`,
      ),
    );
  for (const subscription of candidates) {
    const days = Math.ceil(
      ((subscription.currentPeriodEnd?.getTime() ?? 0) - now.getTime()) / 86400000,
    );
    const threshold = days <= 1 ? 1 : 7;
    const key = `grant-reminder-${subscription.id}-${subscription.currentPeriodEnd?.toISOString()}-${threshold}`;
    const title = `Complimentary plan ends in ${threshold} day(s)`;
    const body = `Contact sales to continue. / योजना समाप्त होने वाली है। जारी रखने के लिए बिक्री टीम से संपर्क करें।`;
    await notifyGrantOwners(subscription.tenantId, 'grant.reminder', title, body, key);
    if (subscription.grantedByStaffId)
      await db.transaction(async (tx) => {
        await tx
          .select({ id: subscriptions.id })
          .from(subscriptions)
          .where(eq(subscriptions.id, subscription.id))
          .for('update');
        const [existing] = await tx
          .select({ id: staffNotifications.id })
          .from(staffNotifications)
          .where(
            and(
              eq(staffNotifications.recipientStaffId, subscription.grantedByStaffId!),
              eq(staffNotifications.type, key),
            ),
          );
        if (!existing)
          await tx
            .insert(staffNotifications)
            .values({ recipientStaffId: subscription.grantedByStaffId!, type: key, title, body });
      });
  }
  return candidates.length;
}

/** Read-only nightly alerts; legacy grants require staff review before conversion. */
export async function auditSubscriptionPlanConsistency() {
  const mismatches = await db
    .select({ tenantId: tenants.id, tenantPlan: tenants.plan, subscriptionPlan: plans.key })
    .from(subscriptions)
    .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(
      sql`${subscriptions.status} IN ('ACTIVE','TRIALING','PAST_DUE') AND ${tenants.plan} <> ${plans.key}`,
    );
  if (mismatches.length) logger.error({ mismatches }, 'Subscription and tenant plans disagree');
  const legacy = await db
    .select({ tenantId: subscriptions.tenantId })
    .from(subscriptions)
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(
      and(
        eq(subscriptions.provider, 'manual'),
        eq(subscriptions.status, 'ACTIVE'),
        eq(subscriptions.isComplimentary, false),
        isNull(subscriptions.currentPeriodEnd),
        isNull(subscriptions.grantedByStaffId),
        sql`${plans.key} <> ${DEFAULT_PLAN_KEY}`,
      ),
    );
  if (legacy.length)
    logger.warn(
      { legacyGrantTenantIds: legacy.map((item) => item.tenantId) },
      'Legacy manual grants require billing review; no expiry applied',
    );
  return mismatches.length;
}
