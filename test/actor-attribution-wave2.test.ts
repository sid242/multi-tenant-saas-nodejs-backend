import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import type { Request } from 'express';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  payments,
  plans,
  platformRoles,
  platformStaff,
  roles,
  sessions,
  subscriptions,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  userGroups,
  users,
  whatsAppBusinessAccounts,
  whatsAppContacts,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { encrypt } from '@/lib/crypto';
import * as groupsRepo from '@/modules/access/groups/groups.repository';
import { policiesRepo } from '@/modules/access/pbac/admin/policies.repository';
import { resolveMyCapabilities } from '@/modules/access/pbac/capabilities.service';
import * as analyticsRepo from '@/modules/analytics/analytics.repository';
import * as auditRepo from '@/modules/audit/audit.repository';
import * as billingRepo from '@/modules/billing/billing.repository';
import * as emailRepo from '@/modules/email-templates/email-templates.repository';
import * as invitationRepo from '@/modules/identity/invitations/invitations.repository';
import { markSessionRotated } from '@/modules/identity/sessions/sessions.repository';
import { ssoRepo } from '@/modules/identity/sso/sso.repository';
import * as accountRepo from '@/modules/whatsapp/repositories/whatsapp-account.repository';
import * as campaignRepo from '@/modules/whatsapp/repositories/whatsapp-campaign.repository';
import * as conversationRepo from '@/modules/whatsapp/repositories/whatsapp-conversation.repository';
import * as templateRepo from '@/modules/whatsapp/repositories/whatsapp-template.repository';
import { assignConversation } from '@/modules/whatsapp/services/whatsapp-conversation.service';
import { getDecryptedAccountToken } from '@/modules/whatsapp/services/whatsapp-onboarding.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const tenantId = randomUUID();
const otherTenantId = randomUUID();
const userId = randomUUID();
const otherUserId = randomUUID();
const memberId = randomUUID();
const otherMemberId = randomUUID();
const roleId = randomUUID();
const staffId = randomUUID();

test('L1: group actor constraints reject cross-tenant members and preserve tenant identity on deletion', async () => {
  await assert.rejects(
    db.insert(userGroups).values({
      name: 'Invalid actor',
      slug: randomUUID(),
      scope: 'TENANT',
      tenantId,
      createdByMemberId: otherMemberId,
    }),
  );
  const temporaryUserId = randomUUID(),
    temporaryMemberId = randomUUID(),
    groupId = randomUUID();
  try {
    await db
      .insert(users)
      .values({ id: temporaryUserId, email: `${temporaryUserId}@example.test` });
    await db
      .insert(tenantMembers)
      .values({ id: temporaryMemberId, tenantId, userId: temporaryUserId });
    await db.insert(userGroups).values({
      id: groupId,
      name: 'Historic attribution',
      slug: randomUUID(),
      scope: 'TENANT',
      tenantId,
      createdByMemberId: temporaryMemberId,
      updatedByMemberId: temporaryMemberId,
    });
    await db.delete(tenantMembers).where(eq(tenantMembers.id, temporaryMemberId));
    const [group] = await db.select().from(userGroups).where(eq(userGroups.id, groupId));
    assert.equal(group?.tenantId, tenantId);
    assert.equal(group?.createdByMemberId, null);
    assert.equal(group?.updatedByMemberId, null);
  } finally {
    await db.delete(userGroups).where(eq(userGroups.id, groupId));
    await db.delete(tenantMembers).where(eq(tenantMembers.id, temporaryMemberId));
    await db.delete(users).where(eq(users.id, temporaryUserId));
  }
});

test('L1: reports derive member creators from tenant-bound user attribution', async () => {
  await withTenantTransaction(tenantId, async () => {
    const created = await analyticsRepo.createReportDefinition({
      tenantId,
      name: 'Actor report',
      type: 'MEMBERS',
      createdBy: userId,
    });
    assert.equal(created?.createdBy, userId);
    assert.equal(created?.createdByMemberId, memberId);
    const missing = await analyticsRepo.createReportDefinition({
      tenantId,
      name: 'External actor report',
      type: 'MEMBERS',
      createdBy: otherUserId,
    });
    assert.equal(missing?.createdByMemberId, null);
    const system = await analyticsRepo.createReportDefinition({
      tenantId,
      name: 'System report',
      type: 'MEMBERS',
    });
    assert.equal(system?.createdByMemberId, null);
    assert.equal(system?.createdBy, null);
  });
});

test('L1: audit policy upserts keep legacy and member attribution in sync', async () => {
  await withTenantTransaction(tenantId, async () => {
    const created = await auditRepo.upsertTenantAuditPolicy(tenantId, {
      retentionDays: 90,
      updatedBy: userId,
    });
    assert.equal(created.updatedBy, userId);
    assert.equal(created.updatedByMemberId, memberId);
    const unchanged = await auditRepo.upsertTenantAuditPolicy(tenantId, { retentionDays: 91 });
    assert.equal(unchanged.updatedBy, userId);
    assert.equal(unchanged.updatedByMemberId, memberId);
    const missing = await auditRepo.upsertTenantAuditPolicy(tenantId, {
      retentionDays: 92,
      updatedBy: otherUserId,
    });
    assert.equal(missing.updatedBy, otherUserId);
    assert.equal(missing.updatedByMemberId, null);
    const cleared = await auditRepo.upsertTenantAuditPolicy(tenantId, {
      retentionDays: 93,
      updatedBy: null,
    });
    assert.equal(cleared.updatedBy, null);
    assert.equal(cleared.updatedByMemberId, null);
  });
});

test('L1: WhatsApp templates and campaigns stamp actors and preserve creators on provider edits', async () => {
  await withTenantTransaction(tenantId, async (tx) => {
    const [account] = await tx
      .insert(whatsAppBusinessAccounts)
      .values({
        tenantId,
        wabaId: randomUUID(),
        displayName: 'Actor test',
        encryptedAccessToken: 'synthetic-fixture',
      })
      .returning();
    assert.ok(account);
    const template = await templateRepo.createTemplate({
      tenantId,
      businessAccountId: account.id,
      name: `actor_${randomUUID()}`,
      category: 'UTILITY',
      createdBy: userId,
      updatedBy: userId,
      createdByMemberId: otherMemberId,
      updatedByMemberId: otherMemberId,
    });
    assert.equal(template.createdBy, userId);
    assert.equal(template.createdByMemberId, memberId);
    assert.equal(template.updatedByMemberId, memberId);
    const providerUpdate = await templateRepo.updateTemplate(tenantId, template.id, {
      status: 'APPROVED',
      createdBy: otherUserId,
      createdByMemberId: otherMemberId,
      updatedByMemberId: otherMemberId,
    });
    assert.equal(providerUpdate?.createdBy, userId);
    assert.equal(providerUpdate?.createdByMemberId, memberId);
    assert.equal(providerUpdate?.updatedByMemberId, memberId);
    const changed = await templateRepo.updateTemplate(tenantId, template.id, {
      updatedBy: otherUserId,
    });
    assert.equal(changed?.updatedBy, otherUserId);
    assert.equal(changed?.updatedByMemberId, null);
    const campaign = await campaignRepo.createCampaign({
      tenantId,
      templateId: template.id,
      phoneNumberId: 'synthetic-number',
      name: 'Actor campaign',
      createdBy: userId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(campaign.createdBy, userId);
    assert.equal(campaign.createdByMemberId, memberId);
    const campaignUpdate = await campaignRepo.updateCampaign(tenantId, campaign.id, {
      name: 'Updated',
      createdBy: otherUserId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(campaignUpdate?.createdBy, userId);
    assert.equal(campaignUpdate?.createdByMemberId, memberId);
  });
});

test('L1: WhatsApp conversation assignees are active workspace users, with compatible dual writes', async () => {
  // Roll back this fixture so immutable security audit rows need no destructive cleanup.
  const rollback = new Error('Rollback conversation fixture');
  await assert.rejects(
    () =>
      withTenantTransaction(tenantId, async (tx) => {
        const [contact] = await tx
          .insert(whatsAppContacts)
          .values({ tenantId, phoneNumber: '+15550001111' })
          .returning();
        assert.ok(contact);
        const conversation = await conversationRepo.createConversation(
          {
            tenantId,
            contactId: contact.id,
            phoneNumberId: 'synthetic-number',
            assignedStaffId: userId,
            assignedMemberId: otherMemberId,
            createdByMemberId: otherMemberId,
          },
          userId,
        );
        assert.equal(conversation.createdByMemberId, memberId);
        assert.equal(conversation.assignedStaffId, userId);
        assert.equal(conversation.assignedMemberId, memberId);
        for (const invalidUserId of [otherUserId, randomUUID()]) {
          await assert.rejects(
            () => assignConversation(tenantId, userId, conversation.id, invalidUserId),
            { status: 400, message: 'Invalid assigned member' },
          );
        }
        await tx
          .update(tenantMembers)
          .set({ status: 'SUSPENDED' })
          .where(eq(tenantMembers.id, memberId));
        await assert.rejects(() => assignConversation(tenantId, userId, conversation.id, userId), {
          status: 400,
          message: 'Invalid assigned member',
        });
        await tx
          .update(tenantMembers)
          .set({ status: 'ACTIVE' })
          .where(eq(tenantMembers.id, memberId));
        const cleared = await assignConversation(tenantId, userId, conversation.id, null);
        assert.equal(cleared?.assignedStaffId, null);
        assert.equal(cleared?.assignedMemberId, null);
        const assigned = await assignConversation(tenantId, userId, conversation.id, userId);
        assert.equal(assigned?.assignedStaffId, userId);
        assert.equal(assigned?.assignedMemberId, memberId);
        const providerUpdate = await conversationRepo.updateConversation(
          tenantId,
          conversation.id,
          {
            unreadCount: 1,
            assignedMemberId: otherMemberId,
            createdByMemberId: otherMemberId,
          },
        );
        assert.equal(providerUpdate?.assignedMemberId, memberId);
        assert.equal(providerUpdate?.createdByMemberId, memberId);
        throw rollback;
      }),
    (error: unknown) => error === rollback,
  );
});

before(async () => {
  await db.insert(tenants).values([
    { id: tenantId, name: 'Actor A', slug: `actor-${tenantId}`, status: 'ACTIVE' },
    { id: otherTenantId, name: 'Actor B', slug: `actor-${otherTenantId}`, status: 'ACTIVE' },
  ]);
  await db.insert(users).values([
    { id: userId, email: `actor-${userId}@example.test` },
    { id: otherUserId, email: `actor-${otherUserId}@example.test` },
  ]);
  await db.insert(tenantMembers).values([
    { id: memberId, tenantId, userId, status: 'ACTIVE' },
    { id: otherMemberId, tenantId: otherTenantId, userId: otherUserId, status: 'ACTIVE' },
  ]);
  await db.insert(platformRoles).values({ id: roleId, key: `actor-${roleId}`, name: 'Actor test' });
  await db.insert(platformStaff).values({
    id: staffId,
    roleId,
    email: `actor-${staffId}@example.test`,
    displayName: 'Actor test',
    passwordHash: 'synthetic-not-a-password-hash',
  });
});

after(async () => {
  try {
    await db.delete(tenants).where(inArray(tenants.id, [tenantId, otherTenantId]));
    await db.delete(users).where(inArray(users.id, [userId, otherUserId]));
    await db.delete(platformStaff).where(eq(platformStaff.id, staffId));
    await db.delete(platformRoles).where(eq(platformRoles.id, roleId));
  } finally {
    await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
  }
});

test('L1: policy create/update dual-write authenticated user attribution; platform policy records staff', async () => {
  const input = {
    name: `Actor-${randomUUID()}`,
    resource: 'leads',
    action: 'read',
    effect: 'allow' as const,
    conditions: { always: true },
    priority: 0,
    isActive: true,
  };
  const created = await policiesRepo.createPolicy(tenantId, input, userId);
  assert.equal(created.createdBy, userId);
  assert.equal(created.createdByMemberId, memberId);
  assert.equal(created.updatedByMemberId, memberId);
  const updated = await policiesRepo.updatePolicy(
    tenantId,
    created.id,
    { description: 'Updated' },
    otherUserId,
  );
  assert.equal(updated?.updatedBy, otherUserId);
  assert.equal(updated?.updatedByMemberId, null, 'another tenant membership is not the actor');
  assert.equal(updated?.createdByMemberId, memberId);
  const noActor = await policiesRepo.updatePolicy(tenantId, created.id, {
    description: 'System update',
  });
  assert.equal(noActor?.updatedBy, otherUserId);
  assert.equal(noActor?.updatedByMemberId, null);
  const platform = await policiesRepo.createPlatformPolicy(
    { ...input, name: `Staff-${randomUUID()}` },
    staffId,
  );
  try {
    assert.equal(platform.createdByStaffId, staffId);
    assert.equal(platform.createdByMemberId, null);
    assert.equal(platform.createdBy, null);
  } finally {
    await policiesRepo.deletePlatformPolicy(platform.id);
  }
});

test('L1: groups stamp tenant members and ignore forged actor IDs on create/update', async () => {
  await withTenantTransaction(tenantId, async () => {
    const created = await groupsRepo.createGroup({
      tenantId,
      scope: 'TENANT',
      name: 'Actors',
      slug: `actor-${randomUUID()}`,
      createdBy: userId,
      updatedBy: userId,
      createdByMemberId: otherMemberId,
      updatedByMemberId: otherMemberId,
    });
    assert.equal(created.createdByMemberId, memberId);
    assert.equal(created.updatedByMemberId, memberId);
    assert.equal(created.createdBy, userId);
    const updated = await groupsRepo.updateGroup(created.id, 'TENANT', tenantId, {
      description: 'Updated',
      updatedBy: otherUserId,
      createdBy: otherUserId,
      createdByMemberId: otherMemberId,
      updatedByMemberId: otherMemberId,
    });
    assert.equal(updated?.createdBy, userId);
    assert.equal(updated?.createdByMemberId, memberId);
    assert.equal(updated?.updatedBy, otherUserId);
    assert.equal(updated?.updatedByMemberId, null);
    const noActor = await groupsRepo.updateGroup(created.id, 'TENANT', tenantId, {
      updatedByMemberId: otherMemberId,
      description: 'System update',
    });
    assert.equal(noActor?.updatedByMemberId, null);
  });
  const platform = await groupsRepo.createGroup({
    scope: 'PLATFORM',
    tenantId: null,
    name: 'Staff',
    slug: `actor-${randomUUID()}`,
    createdBy: staffId,
    updatedBy: staffId,
    createdByMemberId: otherMemberId,
    updatedByMemberId: otherMemberId,
  });
  try {
    assert.equal(platform.createdByMemberId, null);
    assert.equal(platform.updatedByMemberId, null);
    assert.equal(platform.createdBy, staffId);
    assert.equal(platform.createdByStaffId, staffId);
    assert.equal(platform.updatedByStaffId, staffId);
    const [added] = await groupsRepo.addGroupMembers([
      {
        groupId: platform.id,
        staffId,
        addedBy: staffId,
        addedByMemberId: otherMemberId,
        addedByStaffId: otherMemberId,
      },
    ]);
    assert.equal(added?.addedByMemberId, null);
    assert.equal(added?.addedByStaffId, staffId);
  } finally {
    await db.delete(userGroups).where(eq(userGroups.id, platform.id));
  }
});

test('L1: email template/version creators derive from tenant-bound users and survive content edits', async () => {
  await withTenantTransaction(tenantId, async () => {
    const created = await emailRepo.createTemplate({
      tenantId,
      name: 'Actors',
      slug: `actor-${randomUUID()}`,
      subject: 'Test',
      htmlContent: '<p>Test</p>',
      createdById: userId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(created.createdByMemberId, memberId);
    assert.equal(created.createdById, userId);
    const updated = await emailRepo.updateTemplate(created.id, tenantId, {
      subject: 'Changed',
      createdById: otherUserId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(updated?.createdById, userId);
    assert.equal(updated?.createdByMemberId, memberId);
    const version = await emailRepo.createTemplateVersion({
      tenantId,
      templateId: created.id,
      version: 1,
      subject: 'Test',
      htmlContent: '<p>Test</p>',
      createdById: userId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(version.createdById, userId);
    assert.equal(version.createdByMemberId, memberId);
    const missing = await emailRepo.createTemplateVersion({
      tenantId,
      templateId: created.id,
      version: 2,
      subject: 'Test',
      htmlContent: '<p>Test</p>',
      createdById: otherUserId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(missing.createdByMemberId, null);
  });
});

test('L1: group membership, invitations and SCIM tokens overwrite forged member actors', async () => {
  await withTenantTransaction(tenantId, async () => {
    const group = await groupsRepo.createGroup({
      tenantId,
      scope: 'TENANT',
      name: 'Membership actors',
      slug: randomUUID(),
    });
    const [added] = await groupsRepo.addGroupMembers([
      { tenantId, groupId: group.id, userId, addedBy: userId, addedByMemberId: otherMemberId },
    ]);
    assert.equal(added?.addedByMemberId, memberId);
    const [role] = await db.select().from(roles).limit(1);
    assert.ok(role);
    const invite = await invitationRepo.createInvitation({
      tenantId,
      email: `${randomUUID()}@example.test`,
      roleId: role.id,
      tokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 60000),
      invitedByUserId: userId,
      invitedByMemberId: otherMemberId,
    });
    assert.equal(invite.invitedByMemberId, memberId);
    assert.equal(invite.invitedByUserId, userId);
    const token = await ssoRepo.createScimToken({
      tenantId,
      name: 'Actor token',
      tokenHash: randomUUID(),
      tokenPrefix: 'test',
      createdByUserId: userId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(token.createdByMemberId, memberId);
    const outside = await ssoRepo.createScimToken({
      tenantId,
      name: 'External actor token',
      tokenHash: randomUUID(),
      tokenPrefix: 'test',
      createdByUserId: otherUserId,
      createdByMemberId: otherMemberId,
    });
    assert.equal(outside.createdByMemberId, null);
  });
});

test('L1: account connections and activity records resolve only same-tenant members', async () => {
  await withTenantTransaction(tenantId, async () => {
    const input = {
      tenantId,
      wabaId: randomUUID(),
      displayName: 'Connection',
      encryptedAccessToken: 'synthetic',
      connectedBy: userId,
      connectedByMemberId: otherMemberId,
    };
    const created = await accountRepo.createOrUpdateAccount(input);
    assert.equal(created.connectedByMemberId, memberId);
    assert.equal(created.createdByMemberId, memberId);
    assert.equal(created.updatedByMemberId, memberId);
    const unchanged = await accountRepo.createOrUpdateAccount({
      ...input,
      connectedBy: undefined,
      displayName: 'Provider refresh',
    });
    assert.equal(unchanged.connectedByMemberId, memberId);
    assert.equal(unchanged.connectedBy, userId);
    const external = await accountRepo.createOrUpdateAccount({
      ...input,
      connectedBy: otherUserId,
    });
    assert.equal(external.connectedByMemberId, null);
    assert.equal(external.createdByMemberId, memberId);
    const activity = await analyticsRepo.insertActivityFeedItem({
      tenantId,
      actorId: userId,
      verb: 'TEST',
      entityType: 'MEMBER',
      summary: 'Actor test',
    });
    assert.equal(activity?.actorMemberId, memberId);
    const outside = await analyticsRepo.insertActivityFeedItem({
      tenantId,
      actorId: otherUserId,
      verb: 'TEST',
      entityType: 'MEMBER',
      summary: 'Actor test',
    });
    assert.equal(outside?.actorMemberId, null);
  });
});

test('WhatsApp credentials resolve the requested account and cannot cross tenant boundaries', async () => {
  const [foreignAccount] = await db
    .insert(whatsAppBusinessAccounts)
    .values({
      tenantId: otherTenantId,
      wabaId: randomUUID(),
      displayName: 'Foreign credential',
      encryptedAccessToken: 'unreadable-foreign-token',
    })
    .returning();
  assert.ok(foreignAccount);
  await withTenantTransaction(tenantId, async () => {
    await accountRepo.createOrUpdateAccount({
      tenantId,
      wabaId: randomUUID(),
      displayName: 'First credential',
      encryptedAccessToken: encrypt('synthetic-first-token', { context: 'whatsapp-token' }),
      connectedBy: userId,
    });
    const target = await accountRepo.createOrUpdateAccount({
      tenantId,
      wabaId: randomUUID(),
      displayName: 'Requested credential',
      encryptedAccessToken: encrypt('synthetic-requested-token', { context: 'whatsapp-token' }),
      connectedBy: userId,
      createdByMemberId: otherMemberId,
      updatedByMemberId: otherMemberId,
    });
    assert.equal(target.createdByMemberId, memberId);
    assert.equal(target.updatedByMemberId, memberId);
    const selected = await getDecryptedAccountToken(tenantId, undefined, target.id);
    assert.equal(selected.account.id, target.id);
    assert.equal(selected.accessToken, 'synthetic-requested-token');
  });
  await assert.rejects(getDecryptedAccountToken(tenantId, undefined, foreignAccount.id), {
    status: 404,
  });
});

test('L1: session rotation preserves the legacy link and stamps the explicit session FK', async () => {
  const [first, second] = await db
    .insert(sessions)
    .values(
      [1, 2].map(() => ({
        userId,
        refreshTokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60000),
      })),
    )
    .returning();
  assert.ok(first);
  assert.ok(second);
  await markSessionRotated(first.id, second.id);
  const [rotated] = await db.select().from(sessions).where(eq(sessions.id, first.id));
  assert.equal(rotated?.replacedBySessionId, second.id);
  assert.equal(rotated?.replacedBy, second.id);
  await db.delete(sessions).where(eq(sessions.id, second.id));
  const [cleaned] = await db.select().from(sessions).where(eq(sessions.id, first.id));
  assert.equal(cleaned?.replacedBySessionId, null);
  assert.equal(cleaned?.replacedBy, second.id);
});

test('L1: refunds and overrides resolve staff actors and preserve provider/system labels', async () => {
  const [payment] = await db
    .insert(payments)
    .values({ tenantId, amountMinor: 100, status: 'PAID' })
    .returning();
  assert.ok(payment);
  const refund = await billingRepo.createRefund({
    tenantId,
    paymentId: payment.id,
    amountMinor: 10,
    requestedBy: staffId,
    requestedByStaffId: otherMemberId,
  });
  assert.equal(refund.requestedByStaffId, staffId);
  assert.equal(refund.requestedBy, staffId);
  const provider = await billingRepo.createRefund({
    tenantId,
    paymentId: payment.id,
    amountMinor: 10,
    requestedBy: 'razorpay_webhook',
    requestedByStaffId: staffId,
  });
  assert.equal(provider.requestedByStaffId, null);
  assert.equal(provider.requestedBy, 'razorpay_webhook');
  const override = await billingRepo.setTenantEntitlementOverride({
    tenantId,
    entitlementKey: `test-${randomUUID()}`,
    value: 1,
    createdBy: staffId,
  });
  assert.equal(override.createdByStaffId, staffId);
  const system = await billingRepo.setTenantEntitlementOverride({
    tenantId,
    entitlementKey: override.entitlementKey,
    value: 2,
  });
  assert.equal(system.createdByStaffId, null);
  assert.equal(system.createdBy, 'system');
});

test('L1: subscription change actors require an explicit identity type instead of guessing legacy text', async () => {
  const [plan] = await db.select().from(plans).limit(1);
  assert.ok(plan);
  const [subscription] = await db
    .insert(subscriptions)
    .values({ tenantId, planId: plan.id })
    .returning();
  assert.ok(subscription);
  const input = {
    tenantId,
    subscriptionId: subscription.id,
    changeType: 'UPGRADE',
    requestedBy: userId,
    requestedByMemberId: otherMemberId,
    requestedByStaffId: staffId,
  };
  const unknown = await billingRepo.createSubscriptionChange(input);
  assert.equal(unknown.requestedByMemberId, null);
  assert.equal(unknown.requestedByStaffId, null);
  assert.equal(unknown.requestedBy, userId);
  const member = await billingRepo.createSubscriptionChange(input, { type: 'USER', id: userId });
  assert.equal(member.requestedByMemberId, memberId);
  assert.equal(member.requestedByStaffId, null);
  const staff = await billingRepo.createSubscriptionChange(input, { type: 'STAFF', id: staffId });
  assert.equal(staff.requestedByMemberId, null);
  assert.equal(staff.requestedByStaffId, staffId);
  const outside = await billingRepo.createSubscriptionChange(input, {
    type: 'USER',
    id: otherUserId,
  });
  assert.equal(outside.requestedByMemberId, null);
});

test('support capabilities reflect the approved session instead of the impersonated OWNER role', async () => {
  const [ownerRole] = await db.select().from(roles).where(eq(roles.code, 'OWNER')).limit(1);
  assert.ok(ownerRole);
  await db.insert(tenantMemberRoles).values({ tenantId, memberId, roleId: ownerRole.id });
  await invalidateAuthorizationCache(tenantId);
  try {
    const req = {
      tenant: { id: tenantId },
      user: { id: userId },
      membership: { id: memberId, roles: ['OWNER'], roleIds: [ownerRole.id] },
      isSupportSession: true,
      supportSession: { scope: 'READ_ONLY' },
      permissions: ['files:read', 'reports:read'],
    } as unknown as Request;
    const readOnly = await resolveMyCapabilities(req);
    assert.deepEqual(readOnly.roles, ['SUPPORT']);
    assert.deepEqual(readOnly.permissions, ['files:read', 'reports:read']);
    assert.equal(readOnly.pbac.files?.read, true);
    assert.equal(readOnly.pbac.files?.create, false);
    assert.equal(readOnly.pbac.reports?.export, false);
    assert.equal(readOnly.pbac['email-templates']?.update, false);
    const fullAdmin = await resolveMyCapabilities({
      ...req,
      supportSession: { ...req.supportSession, scope: 'FULL_ADMIN' },
      permissions: ['*'],
    } as Request);
    assert.equal(fullAdmin.roles.includes('OWNER'), false);
    assert.deepEqual(fullAdmin.permissions, ['*']);
    assert.equal(fullAdmin.pbac.files?.create, true);
  } finally {
    await db.delete(tenantMemberRoles).where(eq(tenantMemberRoles.memberId, memberId));
    await invalidateAuthorizationCache(tenantId);
  }
});
