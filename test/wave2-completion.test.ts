import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  roles,
  sessions,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  tenantSettings,
  users,
  webhookEndpoints,
  whatsAppBusinessAccounts,
  whatsAppContacts,
  whatsAppConversations,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import * as rbacRepo from '@/modules/access/rbac/rbac.repository';
import * as sessionsRepo from '@/modules/identity/sessions/sessions.repository';
import { createLeadDto } from '@/modules/leads/leads.dto';
import { leadsRepo } from '@/modules/leads/leads.repository';
import { leadsService } from '@/modules/leads/leads.service';
import * as platformRepo from '@/modules/platform/platform.repository';
import * as tenantsConfigService from '@/modules/tenants/tenants-config.service';
import * as tenantsCoreService from '@/modules/tenants/tenants-core.service';
import { updateMemberRoleDto } from '@/modules/tenants/tenants.dto';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';
import * as whatsappAccountService from '@/modules/whatsapp/services/whatsapp-account.service';
import * as convService from '@/modules/whatsapp/services/whatsapp-conversation.service';
import { conversationAssignmentSchema } from '@/modules/whatsapp/validators/whatsapp.dto';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];

after(async () => {
  for (const tenantId of createdTenantIds) {
    await db
      .delete(tenants)
      .where(eq(tenants.id, tenantId))
      .catch(() => {});
  }
  for (const userId of createdUserIds) {
    await db
      .delete(users)
      .where(eq(users.id, userId))
      .catch(() => {});
  }
  await closeQueues();
  await closeSocketEmitter();
  await closeRedisClients();
  await closeDb();
});

test('J5: CHECK constraints and JSONB columns enforce allowed values and storage types', async () => {
  const recoveryCols = await db.execute(sql`
    SELECT table_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_name = 'twoFactorRecoveryCodes'
      AND table_name IN ('User', 'PlatformStaff')
  `);
  assert.equal(recoveryCols.length, 2);
  for (const row of recoveryCols) {
    assert.equal((row as Record<string, unknown>).data_type, 'jsonb');
  }

  await assert.rejects(
    () =>
      db.insert(tenants).values({
        id: randomUUID(),
        name: 'Bad Provisioning Status',
        slug: `bad-prov-${randomUUID().slice(0, 8)}`,
        provisioningStatus: 'BROKEN',
      }),
    (err: { cause?: { constraint_name?: string; message?: string }; message?: string }) =>
      /Tenant_provisioningStatus_check/i.test(
        String(err?.cause?.constraint_name ?? err?.cause?.message ?? err?.message),
      ),
  );

  await assert.rejects(
    () =>
      db.insert(roles).values({
        code: `BAD_ROLE_${randomUUID().slice(0, 6)}`,
        name: 'Bad Scope Role',
        scope: 'INVALID_SCOPE',
      }),
    (err: { cause?: { constraint_name?: string; message?: string }; message?: string }) =>
      /AppRole_scope_check/i.test(
        String(err?.cause?.constraint_name ?? err?.cause?.message ?? err?.message),
      ),
  );

  const tenantId = randomUUID();
  createdTenantIds.push(tenantId);
  await db.insert(tenants).values({
    id: tenantId,
    name: 'Check Tenant',
    slug: `chk-tenant-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
  });

  await assert.rejects(
    () =>
      withTenantTransaction(tenantId, (tx) =>
        tx.insert(webhookEndpoints).values({
          tenantId,
          url: 'https://example.com/hook',
          secretEncrypted: 'enc',
          events: ['member.created'],
          status: 'PAUSED_INVALID',
        }),
      ),
    (err: { cause?: { constraint_name?: string; message?: string }; message?: string }) =>
      /WebhookEndpoint_status_check/i.test(
        String(err?.cause?.constraint_name ?? err?.cause?.message ?? err?.message),
      ),
  );
});

test('J2: provisionTenantTransaction seeds TenantSetting and updateTenantSettings syncs canonical + legacy fields', async () => {
  const userId = randomUUID();
  createdUserIds.push(userId);
  await db.insert(users).values({
    id: userId,
    email: `j2-${userId}@example.com`,
    firstName: 'J2',
    lastName: 'Owner',
    status: 'ACTIVE',
  });

  const provisioned = await tenantsRepo.provisionTenantTransaction({
    creatorUserId: userId,
    name: `J2 Org ${userId.slice(0, 6)}`,
    slug: `j2-org-${userId.slice(0, 8)}`,
    planKey: 'free',
  });
  createdTenantIds.push(provisioned.id);

  await withTenantTransaction(provisioned.id, async (tx) => {
    const [seeded] = await tx
      .select()
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, provisioned.id))
      .limit(1);
    assert.ok(seeded, 'TenantSetting row must be seeded during tenant provisioning');
    assert.equal(seeded.timezone, 'UTC');
    assert.equal(seeded.locale, 'en-US');
    assert.equal(seeded.currency, 'USD');

    await tenantsConfigService.updateTenantSettings(
      provisioned.id,
      {
        timezone: 'Asia/Kolkata',
        locale: 'hi-IN',
        currency: 'INR',
        country: 'IN',
        legalName: 'Wave2 Canonical Pvt Ltd',
        supportEmail: 'support@wave2.test',
      },
      userId,
    );

    const details = await tenantsCoreService.getTenantDetails(provisioned.id);
    assert.equal(details.timezone, 'Asia/Kolkata');
    assert.equal(details.locale, 'hi-IN');
    assert.equal(details.currency, 'INR');
    assert.equal(details.country, 'IN');
    assert.equal(details.legalName, 'Wave2 Canonical Pvt Ltd');
    assert.equal(details.supportEmail, 'support@wave2.test');
  });

  const [mirroredTenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, provisioned.id))
    .limit(1);
  assert.equal(mirroredTenant?.timezone, 'Asia/Kolkata');
  assert.equal(mirroredTenant?.locale, 'hi-IN');
  assert.equal(mirroredTenant?.currency, 'INR');
  assert.equal(mirroredTenant?.legalName, 'Wave2 Canonical Pvt Ltd');

  const platformDetail = await platformRepo.findTenantDetailById(provisioned.id);
  assert.equal(platformDetail?.timezone, 'Asia/Kolkata');
  assert.equal(platformDetail?.locale, 'hi-IN');
  assert.equal(platformDetail?.supportEmail, 'support@wave2.test');
});

test('L1: WhatsAppConversation.assignedMemberId & Lead.valueMinor work across validators, services, and queries', async () => {
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  createdTenantIds.push(tenantId, otherTenantId);
  createdUserIds.push(userId, otherUserId);

  const parsedNew = conversationAssignmentSchema.parse({ assignedMemberId: userId });
  assert.equal(parsedNew.assignedMemberId, userId);

  await db.insert(tenants).values([
    { id: tenantId, name: 'WA L1 A', slug: `wa-l1-a-${tenantId.slice(0, 8)}`, status: 'ACTIVE' },
    {
      id: otherTenantId,
      name: 'WA L1 B',
      slug: `wa-l1-b-${otherTenantId.slice(0, 8)}`,
      status: 'ACTIVE',
    },
  ]);
  await db.insert(users).values([
    { id: userId, email: `wa-a-${userId}@example.com`, status: 'ACTIVE' },
    { id: otherUserId, email: `wa-b-${otherUserId}@example.com`, status: 'ACTIVE' },
  ]);

  let memberId = '';
  let otherMemberId = '';
  await withTenantTransaction(otherTenantId, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId: otherTenantId, userId: otherUserId, status: 'ACTIVE' })
      .returning();
    otherMemberId = m!.id;
  });

  await withTenantTransaction(tenantId, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId, userId, status: 'ACTIVE' })
      .returning();
    memberId = m!.id;

    const [contact] = await tx
      .insert(whatsAppContacts)
      .values({ tenantId, phoneNumber: '+15550009999', createdByMemberId: memberId })
      .returning();
    const [conv] = await tx
      .insert(whatsAppConversations)
      .values({
        tenantId,
        phoneNumberId: 'pn-wave2-1',
        contactId: contact!.id,
        status: 'OPEN',
        createdByMemberId: memberId,
      })
      .returning();

    const updated = await convService.assignConversation(tenantId, userId, conv!.id, null, {
      assignedMemberId: memberId,
    });
    assert.ok(updated);
    assert.equal(updated.assignedMemberId, memberId);
    assert.equal(updated.assignedStaffId, userId);

    await assert.rejects(() =>
      convService.assignConversation(tenantId, userId, conv!.id, null, {
        assignedMemberId: otherMemberId,
      }),
    );

    const parsedLead = createLeadDto.parse({
      name: 'Wave2 Lead Minor Value',
      email: 'lead-minor@example.test',
      status: 'new',
      valueMinor: 4200,
      isConfidential: false,
    });
    const createdLead = await leadsService.createLead(
      tenantId,
      parsedLead,
      userId,
      tx as unknown as typeof db,
    );
    assert.equal(createdLead.value, 4200);
    assert.equal(createdLead.valueMinor, 4200);

    const listed = await leadsRepo.listLeads(
      tenantId,
      { page: 1, limit: 10 },
      undefined,
      tx as unknown as typeof db,
    );
    const hit = listed.items.find((l) => l.id === createdLead.id);
    assert.equal(hit?.valueMinor, 4200);
  });
});

test('J9: Temporal TenantMemberRole grants & Session forensic revocation columns work end-to-end', async () => {
  const pastCheck = updateMemberRoleDto.safeParse({
    role: 'ADMIN',
    validTo: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.equal(pastCheck.success, false);

  const tenantId = randomUUID();
  const grantorUserId = randomUUID();
  const targetUserId = randomUUID();
  createdTenantIds.push(tenantId);
  createdUserIds.push(grantorUserId, targetUserId);

  await db.insert(tenants).values({
    id: tenantId,
    name: 'Temporal Tenant',
    slug: `temp-role-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
  });
  await db.insert(users).values([
    { id: grantorUserId, email: `grantor-${grantorUserId}@example.com`, status: 'ACTIVE' },
    { id: targetUserId, email: `target-${targetUserId}@example.com`, status: 'ACTIVE' },
  ]);

  const roleId = randomUUID();
  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(roles).values({
      id: roleId,
      tenantId,
      code: 'TEMP_AUDITOR',
      name: 'Temp Auditor',
      scope: 'TENANT',
      isActive: true,
    });
    const [grantor] = await tx
      .insert(tenantMembers)
      .values({ tenantId, userId: grantorUserId, status: 'ACTIVE' })
      .returning();
    const [target] = await tx
      .insert(tenantMembers)
      .values({ tenantId, userId: targetUserId, status: 'ACTIVE' })
      .returning();

    // Future validFrom -> inactive now
    await rbacRepo.assignRoleToMember(target!.id, roleId, tenantId, {
      validFrom: new Date(Date.now() + 3600_000),
      validTo: new Date(Date.now() + 7200_000),
      grantedByMemberId: grantor!.id,
    });
    assert.equal((await rbacRepo.getMemberRoles(target!.id)).length, 0);

    // Expired validTo -> inactive now
    await rbacRepo.assignRoleToMember(target!.id, roleId, tenantId, {
      validFrom: new Date(Date.now() - 7200_000),
      validTo: new Date(Date.now() - 60_000),
      grantedByMemberId: grantor!.id,
    });
    assert.equal((await rbacRepo.getMemberRoles(target!.id)).length, 0);

    // Active window -> visible in getMemberRoles & stores grantedByMemberId
    await rbacRepo.assignRoleToMember(target!.id, roleId, tenantId, {
      validFrom: new Date(Date.now() - 60_000),
      validTo: new Date(Date.now() + 3600_000),
      grantedByMemberId: grantor!.id,
    });
    const activeRoles = await rbacRepo.getMemberRoles(target!.id);
    assert.equal(activeRoles.length, 1);
    assert.equal(activeRoles[0]?.id, roleId);

    const [row] = await tx
      .select()
      .from(tenantMemberRoles)
      .where(eq(tenantMemberRoles.memberId, target!.id))
      .limit(1);
    assert.equal(row?.grantedByMemberId, grantor!.id);
    assert.ok(row?.validFrom);
    assert.ok(row?.validTo);
  });

  // Forensic session revocation columns
  const s1 = await sessionsRepo.createSessionRecord({
    userId: targetUserId,
    refreshToken: `tok-${randomUUID()}`,
    expiresInSeconds: 3600,
  });
  const revoked = await sessionsRepo.revokeSessionById(s1.id, targetUserId, 'FORENSIC_AUDIT_TEST');
  assert.equal(revoked, true);
  const [s1Row] = await db.select().from(sessions).where(eq(sessions.id, s1.id)).limit(1);
  assert.equal(s1Row?.isRevoked, true);
  assert.ok(s1Row?.revokedAt);
  assert.equal(s1Row?.revokedReason, 'FORENSIC_AUDIT_TEST');
});

test('J8: WhatsAppBusinessAccount.tokenExpiresAt surfaces tokenExpiringSoon & restricts expired tokens', async () => {
  const tenantId = randomUUID();
  createdTenantIds.push(tenantId);
  await db.insert(tenants).values({
    id: tenantId,
    name: 'WA Token Expiry',
    slug: `wa-exp-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
  });

  await withTenantTransaction(tenantId, async (tx) => {
    const soon = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    const [acc] = await tx
      .insert(whatsAppBusinessAccounts)
      .values({
        tenantId,
        wabaId: `waba-soon-${tenantId.slice(0, 6)}`,
        displayName: 'Expiring Soon WABA',
        encryptedAccessToken: 'enc-token',
        connectionStatus: 'CONNECTED',
        tokenExpiresAt: soon,
      })
      .returning();

    const fetched = await whatsappAccountService.getAccount(tenantId);
    assert.equal(fetched?.tokenExpiringSoon, true);
    assert.ok(fetched?.tokenExpiresAt);

    const warnCheck = await whatsappAccountService.checkAndFlagExpiringWhatsAppTokens(tenantId);
    assert.equal(warnCheck.expiringSoon, 1);
    assert.equal(warnCheck.restricted, 0);

    await tx
      .update(whatsAppBusinessAccounts)
      .set({ tokenExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(whatsAppBusinessAccounts.id, acc!.id));

    const expiredCheck = await whatsappAccountService.checkAndFlagExpiringWhatsAppTokens(tenantId);
    assert.equal(expiredCheck.restricted, 1);

    const [afterRow] = await tx
      .select({ connectionStatus: whatsAppBusinessAccounts.connectionStatus })
      .from(whatsAppBusinessAccounts)
      .where(eq(whatsAppBusinessAccounts.id, acc!.id))
      .limit(1);
    assert.equal(afterRow?.connectionStatus, 'RESTRICTED');
  });
});
