import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import express from 'express';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { cacheRedis, closeRedisClients, redis } from '@/config/redis';
import {
  activityFeed,
  addresses,
  auditLogs,
  departments,
  emailTemplates,
  emailTemplateVersions,
  files,
  memberDataScopes,
  permissions,
  policies,
  reportDefinitions,
  reportRuns,
  rolePermissions,
  rolePolicies,
  roles,
  shifts,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  usageDaily,
  userGroups,
  users,
  whatsAppBusinessAccounts,
  whatsAppCampaignRecipients,
  whatsAppCampaigns,
  whatsAppContactConsents,
  whatsAppContacts,
  whatsAppConversations,
  whatsAppMessages,
  whatsAppPhoneNumbers,
  whatsAppTemplates,
  whatsAppUsageRecords,
} from '@/db/schema';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { errorHandler } from '@/middleware/error';
import groupsRouter from '@/modules/access/groups/groups.routes';
import { requireAuth } from '@/modules/access/guards/auth';
import { requireTenant } from '@/modules/access/guards/tenant';
import { getMyCapabilities } from '@/modules/access/pbac/capabilities.service';
import {
  requirePolicyReadContext,
  requireResourcePolicy,
} from '@/modules/access/pbac/context/pbac.resource-scope';
import addressesRouter from '@/modules/addresses/addresses.routes';
import { listReportFileRows } from '@/modules/analytics/analytics.repository';
import { tenantAnalyticsRouter } from '@/modules/analytics/analytics.routes';
import {
  reportAuthorizationVersion,
  requireReportExport,
} from '@/modules/analytics/reports.policy';
import emailTemplatesRouter from '@/modules/email-templates/email-templates.routes';
import { issueTokens } from '@/modules/identity/sessions/tokens';
import searchRouter from '@/modules/search/search.routes';
import * as waAccountRepo from '@/modules/whatsapp/repositories/whatsapp-account.repository';
import * as campaignRepo from '@/modules/whatsapp/repositories/whatsapp-campaign.repository';
import * as contactRepo from '@/modules/whatsapp/repositories/whatsapp-contact.repository';
import * as waTemplateRepo from '@/modules/whatsapp/repositories/whatsapp-template.repository';
import { requireWhatsAppPhoneTarget } from '@/modules/whatsapp/whatsapp.policy';
import whatsappRouter from '@/modules/whatsapp/whatsapp.routes';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const tenantId = randomUUID(),
  userId = randomUUID(),
  userWithoutScopeId = randomUUID();
const memberId = randomUUID(),
  memberWithoutScopeId = randomUUID(),
  roleId = randomUUID();
const departmentId = randomUUID(),
  otherDepartmentId = randomUUID(),
  shiftId = randomUUID();
const visibleGroupId = randomUUID(),
  hiddenGroupId = randomUUID();
const visibleAddressId = randomUUID(),
  hiddenAddressId = randomUUID();
const visibleReportId = randomUUID(),
  hiddenReportId = randomUUID(),
  ownRunId = randomUUID(),
  otherRunId = randomUUID(),
  ownFileId = randomUUID();
const ownTemplateId = randomUUID(),
  hiddenTemplateId = randomUUID();
const waAccountId = randomUUID(),
  waTemplateId = randomUUID(),
  secondWaTemplateId = randomUUID(),
  hiddenWaTemplateId = randomUUID(),
  waCampaignId = randomUUID(),
  hiddenWaCampaignId = randomUUID(),
  waContactId = randomUUID(),
  foreignWaTenantId = randomUUID(),
  foreignWaTemplateId = randomUUID(),
  foreignWaAccountId = randomUUID(),
  foreignWaContactId = randomUUID();
const waConversationId = randomUUID(),
  hiddenWaConversationId = randomUUID(),
  foreignWaConversationId = randomUUID(),
  waMessageId = randomUUID(),
  hiddenWaMessageId = randomUUID();
const hiddenAccountId = randomUUID(),
  hiddenPhoneId = randomUUID(),
  scopedPhoneId = randomUUID();
const hiddenContactId = randomUUID();
const hiddenContactWithoutShiftId = randomUUID();

test('contact list, search, detail and consent controls agree on owner AND department AND shift scope', async () => {
  const response = await call('/whatsapp/contacts');
  assert.equal(response.status, 200);
  const rows = z
    .object({ data: z.array(z.object({ id: z.string(), canManageConsent: z.boolean() })) })
    .parse(await response.json()).data;
  assert.deepEqual(
    rows.map((row) => row.id),
    [waContactId],
  );
  assert.equal(rows[0]?.canManageConsent, true);
  assert.equal((await call(`/whatsapp/contacts/${hiddenContactId}`)).status, 403);
  assert.equal((await call(`/whatsapp/contacts/${hiddenContactWithoutShiftId}`)).status, 403);
  assert.equal((await call(`/whatsapp/contacts/${foreignWaContactId}`)).status, 404);
  const noScope = await call('/whatsapp/contacts', noScopeToken);
  assert.deepEqual(z.object({ data: z.array(z.unknown()) }).parse(await noScope.json()).data, []);
  const literal = await call('/whatsapp/contacts?search=%25');
  assert.deepEqual(z.object({ data: z.array(z.unknown()) }).parse(await literal.json()).data, []);
  assert.equal((await call('/whatsapp/contacts?limit=-1')).status, 400);
  assert.equal((await call('/whatsapp/contacts/not-a-uuid')).status, 400);
});

test('contact creation stamps trusted member and structured defaults, rejects scope escalation and ignores forged actor IDs', async () => {
  const response = await call('/whatsapp/contacts', token, 'POST', {
    phoneNumber: '+15550123456',
    displayName: 'New contact',
    createdByMemberId: memberWithoutScopeId,
    tenantId: foreignWaTenantId,
  });
  assert.equal(response.status, 201);
  const created = z
    .object({
      data: z.object({
        id: z.string(),
        tenantId: z.string(),
        createdByMemberId: z.string(),
        departmentId: z.string(),
        shiftId: z.string(),
      }),
    })
    .parse(await response.json()).data;
  assert.equal(created.tenantId, tenantId);
  assert.equal(created.createdByMemberId, memberId);
  assert.equal(created.departmentId, departmentId);
  assert.equal(created.shiftId, shiftId);
  try {
    assert.equal(
      (
        await call('/whatsapp/contacts', token, 'POST', {
          phoneNumber: '+15550123457',
          departmentId: otherDepartmentId,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call('/whatsapp/contacts', token, 'POST', {
          phoneNumber: '+15550123458',
          shiftId: null,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call('/whatsapp/contacts', token, 'POST', {
          phoneNumber: '+15550123459',
          departmentId: randomUUID(),
        })
      ).status,
      400,
    );
    assert.equal(
      (await call('/whatsapp/contacts', token, 'POST', { phoneNumber: 'not-a-phone' })).status,
      400,
    );
  } finally {
    await db.delete(whatsAppContacts).where(eq(whatsAppContacts.id, created.id));
  }
});

test('consent updates inherit contact scope and retain the immutable creator across opt-in/out', async () => {
  const body = {
    purpose: 'MARKETING',
    status: 'OPTED_OUT',
    updatedByMemberId: memberWithoutScopeId,
  };
  assert.equal(
    (await call(`/whatsapp/contacts/${hiddenContactId}/consent`, token, 'PATCH', body)).status,
    403,
  );
  assert.equal(
    (await call(`/whatsapp/contacts/${waContactId}/consent`, noScopeToken, 'PATCH', body)).status,
    403,
  );
  const first = await call(`/whatsapp/contacts/${waContactId}/consent`, token, 'PATCH', body);
  assert.equal(first.status, 200);
  const firstData = z
    .object({
      data: z.object({
        id: z.string(),
        createdByMemberId: z.string(),
        updatedByMemberId: z.string(),
        revokedAt: z.string(),
      }),
    })
    .parse(await first.json()).data;
  assert.equal(firstData.createdByMemberId, memberId);
  assert.equal(firstData.updatedByMemberId, memberId);
  await db
    .update(whatsAppContactConsents)
    .set({ createdByMemberId: memberWithoutScopeId })
    .where(eq(whatsAppContactConsents.id, firstData.id));
  const second = await call(`/whatsapp/contacts/${waContactId}/consent`, token, 'PATCH', {
    purpose: 'MARKETING',
    status: 'OPTED_IN',
  });
  assert.equal(second.status, 200);
  const secondData = z
    .object({
      data: z.object({
        id: z.string(),
        createdByMemberId: z.string(),
        updatedByMemberId: z.string(),
        revokedAt: z.null(),
      }),
    })
    .parse(await second.json()).data;
  assert.equal(secondData.id, firstData.id);
  assert.equal(secondData.createdByMemberId, memberWithoutScopeId);
  assert.equal(secondData.updatedByMemberId, memberId);
  await assert.rejects(
    db
      .insert(whatsAppContactConsents)
      .values({ tenantId, contactId: foreignWaContactId, purpose: 'MARKETING' }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'WhatsAppConsent_tenant_contact_fk',
  );
});
let token = '',
  noScopeToken = '',
  base = '';
let server: Server;

before(async () => {
  await db.insert(tenants).values({
    id: tenantId,
    name: 'Scoped administration',
    slug: `scopes-${tenantId}`,
    status: 'ACTIVE',
  });
  await db.insert(users).values([
    { id: userId, email: `${userId}@example.test`, status: 'ACTIVE' },
    { id: userWithoutScopeId, email: `${userWithoutScopeId}@example.test`, status: 'ACTIVE' },
  ]);
  await db.insert(departments).values([
    { id: departmentId, tenantId, name: 'Allowed' },
    { id: otherDepartmentId, tenantId, name: 'Other' },
  ]);
  await db
    .insert(shifts)
    .values({ id: shiftId, tenantId, name: 'Day', startTime: '09:00', endTime: '17:00' });
  await db.insert(tenantMembers).values([
    {
      id: memberId,
      tenantId,
      userId,
      status: 'ACTIVE',
      primaryDepartmentId: departmentId,
      shiftId,
    },
    {
      id: memberWithoutScopeId,
      tenantId,
      userId: userWithoutScopeId,
      status: 'ACTIVE',
      departmentId,
      regionId: '123',
    },
  ]);
  await db.insert(memberDataScopes).values({
    tenantId,
    memberId,
    dimension: 'GEO',
    geoLevel: 2,
    geoEntityId: 123,
    includeChildren: false,
  });
  await db
    .insert(roles)
    .values({ id: roleId, tenantId, name: 'Scoped administrator', scope: 'TENANT' });
  await db.insert(tenantMemberRoles).values([
    { tenantId, memberId, roleId },
    { tenantId, memberId: memberWithoutScopeId, roleId },
  ]);
  const grants = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(
      inArray(permissions.key, [
        'groups:read',
        'groups:update',
        'member-addresses:read',
        'member-addresses:update',
        'reports:read',
        'reports:run',
        'files:read',
        'activity:read',
        'usage:read',
        'analytics:read',
        'email-templates:read',
        'email-templates:write',
        'email-templates:delete',
        'whatsapp:template:read',
        'whatsapp:template:write',
        'whatsapp:template:submit',
        'whatsapp:template:delete',
        'whatsapp:campaign:read',
        'whatsapp:campaign:write',
        'whatsapp:campaign:manage',
        'whatsapp:conversation:read',
        'whatsapp:conversation:reply',
        'whatsapp:conversation:assign',
        'whatsapp:message:read',
        'whatsapp:message:send',
        'whatsapp:usage:read',
        'whatsapp:account:read',
        'whatsapp:account:manage',
        'whatsapp:phone-number:read',
        'whatsapp:phone-number:manage',
        'whatsapp:contact:read',
        'whatsapp:contact:manage',
      ]),
    );
  for (const grant of grants)
    await db.insert(rolePermissions).values({ roleId, permissionId: grant.id });
  for (const resource of [
    'groups',
    'addresses',
    'reports',
    'email-templates',
    'whatsapp-templates',
    'whatsapp-campaigns',
    'whatsapp-conversations',
    'whatsapp-accounts',
    'whatsapp-contacts',
  ])
    for (const action of resource === 'reports'
      ? ['read', 'export']
      : resource === 'whatsapp-templates'
        ? ['read', 'update', 'sync']
        : resource === 'whatsapp-campaigns'
          ? ['read', 'manage', 'create']
          : resource === 'whatsapp-conversations'
            ? ['read', 'assign']
            : resource === 'whatsapp-accounts'
              ? ['read', 'create', 'update']
              : resource === 'whatsapp-contacts'
                ? ['read', 'create', 'update-consent']
                : ['read', 'update']) {
      const [policy] = await db
        .insert(policies)
        .values({
          tenantId,
          name: `${resource} ${action}`,
          resource,
          action,
          effect: 'allow',
          conditions: {
            all: [
              {
                attribute:
                  resource === 'addresses'
                    ? 'resource.memberId'
                    : resource === 'whatsapp-conversations'
                      ? 'resource.assignedMemberId'
                      : 'resource.createdByMemberId',
                operator: '$eq',
                value: 'actor.memberId',
              },
              { attribute: 'resource.departmentId', operator: '$in', value: 'actor.departmentIds' },
              {
                attribute: resource === 'addresses' ? 'resource.stateGeoId' : 'resource.shiftId',
                operator: '$in',
                value: resource === 'addresses' ? 'actor.geoIds' : 'actor.shiftIds',
              },
            ],
          },
        })
        .returning();
      assert.ok(policy);
      await db.insert(rolePolicies).values({ tenantId, roleId, policyId: policy.id });
    }
  await db.insert(userGroups).values([
    {
      id: visibleGroupId,
      tenantId,
      name: 'Allowed',
      slug: `visible-${randomUUID()}`,
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenGroupId,
      tenantId,
      name: 'Hidden',
      slug: `hidden-${randomUUID()}`,
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
  ]);
  await db.insert(addresses).values([
    {
      id: visibleAddressId,
      tenantId,
      ownerType: 'MEMBER',
      ownerId: memberId,
      memberId,
      line1: 'Allowed private address',
      departmentId,
      stateGeoId: 123,
    },
    {
      id: hiddenAddressId,
      tenantId,
      ownerType: 'MEMBER',
      ownerId: memberId,
      memberId,
      line1: 'Hidden private address',
      departmentId,
      stateGeoId: 456,
      isDefault: true,
    },
  ]);
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  const [other] = await db.select().from(users).where(eq(users.id, userWithoutScopeId));
  assert.ok(user && other);
  token = (await issueTokens(user)).accessToken;
  noScopeToken = (await issueTokens(other)).accessToken;
  await db.insert(reportDefinitions).values([
    {
      id: visibleReportId,
      tenantId,
      name: 'Allowed report',
      type: 'FILES',
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenReportId,
      tenantId,
      name: 'Hidden report',
      type: 'FILES',
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
  ]);
  const authorizationVersion = await reportAuthorizationVersion(tenantId);
  await db.insert(reportRuns).values([
    {
      id: ownRunId,
      tenantId,
      definitionId: visibleReportId,
      requestedByMemberId: memberId,
      authorizationVersion,
      downloadUrl: 'https://example.test/own-export',
      status: 'COMPLETED',
    },
    {
      id: otherRunId,
      tenantId,
      definitionId: visibleReportId,
      requestedByMemberId: memberWithoutScopeId,
      authorizationVersion,
      downloadUrl: 'https://example.test/other-export',
      status: 'COMPLETED',
    },
    {
      tenantId,
      definitionId: hiddenReportId,
      requestedByMemberId: memberId,
      authorizationVersion,
      downloadUrl: 'https://example.test/hidden-export',
      status: 'COMPLETED',
    },
  ]);
  await db.insert(files).values([
    {
      id: ownFileId,
      tenantId,
      key: randomUUID(),
      filename: 'Own export file',
      contentType: 'text/plain',
      ownerId: userId,
      ownerMemberId: memberId,
      status: 'UPLOADED',
      size: 40,
    },
    {
      tenantId,
      key: randomUUID(),
      filename: 'Other export file',
      contentType: 'text/plain',
      ownerId: userWithoutScopeId,
      ownerMemberId: memberWithoutScopeId,
      status: 'UPLOADED',
      size: 80,
    },
  ]);
  const [filePolicy] = await db
    .insert(policies)
    .values({
      tenantId,
      name: 'Report file visibility',
      resource: 'files',
      action: 'read',
      effect: 'allow',
      conditions: { attribute: 'resource.ownerMemberId', operator: '$eq', value: 'actor.memberId' },
    })
    .returning();
  assert.ok(filePolicy);
  await db.insert(rolePolicies).values({ tenantId, roleId, policyId: filePolicy.id });
  for (const entry of [
    {
      resource: 'whatsapp-usage',
      conditions: { attribute: 'resource.currency', operator: '$eq', value: 'USD' },
    },
    {
      resource: 'activity',
      conditions: {
        all: [
          { attribute: 'resource.actorMemberId', operator: '$eq', value: 'actor.memberId' },
          { attribute: 'resource.departmentId', operator: '$in', value: 'actor.departmentIds' },
          { attribute: 'resource.shiftId', operator: '$in', value: 'actor.shiftIds' },
        ],
      },
    },
    {
      resource: 'usage',
      conditions: { attribute: 'resource.meter', operator: '$eq', value: 'api.requests' },
    },
    {
      resource: 'analytics',
      conditions: { attribute: 'resource.tenantId', operator: '$eq', value: 'actor.tenantId' },
    },
  ]) {
    const [policy] = await db
      .insert(policies)
      .values({
        tenantId,
        name: entry.resource,
        resource: entry.resource,
        action: 'read',
        effect: 'allow',
        conditions: entry.conditions,
      })
      .returning();
    assert.ok(policy);
    await db.insert(rolePolicies).values({ tenantId, roleId, policyId: policy.id });
  }
  await db.insert(activityFeed).values([
    {
      tenantId,
      actorMemberId: memberId,
      departmentId,
      shiftId,
      verb: 'FILE_UPLOADED',
      entityType: 'FILE',
      summary: 'Visible activity',
    },
    {
      tenantId,
      actorMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
      verb: 'FILE_UPLOADED',
      entityType: 'FILE',
      summary: 'Private department activity',
    },
    {
      tenantId,
      actorMemberId: memberWithoutScopeId,
      departmentId,
      shiftId,
      verb: 'FILE_UPLOADED',
      entityType: 'FILE',
      summary: 'Other member activity',
    },
  ]);
  await db.insert(usageDaily).values([
    { tenantId, meter: 'api.requests', date: '2026-12-03', quantity: 3 },
    { tenantId, meter: 'storage.bytes', date: '2026-12-03', quantity: 999 },
  ]);
  await db.insert(emailTemplates).values([
    {
      id: ownTemplateId,
      tenantId,
      name: 'Allowed template',
      slug: randomUUID(),
      subject: 'Allowed',
      htmlContent: '<p>Allowed</p>',
      currentVersion: 2,
      createdById: userId,
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenTemplateId,
      tenantId,
      name: 'Hidden template',
      slug: randomUUID(),
      subject: 'Hidden',
      htmlContent: '<p>Hidden</p>',
      createdById: userId,
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
  ]);
  await db.insert(emailTemplateVersions).values(
    [ownTemplateId, hiddenTemplateId].map((templateId) => ({
      tenantId,
      templateId,
      version: 1,
      subject: 'Previous',
      htmlContent: '<p>Previous</p>',
      createdById: userId,
    })),
  );
  await db.insert(tenants).values({
    id: foreignWaTenantId,
    name: 'Foreign WhatsApp',
    slug: `wa-scope-${foreignWaTenantId}`,
  });
  await db.insert(whatsAppBusinessAccounts).values([
    {
      id: waAccountId,
      tenantId,
      wabaId: randomUUID(),
      displayName: 'Scoped account',
      encryptedAccessToken: 'synthetic-unused',
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: foreignWaAccountId,
      tenantId: foreignWaTenantId,
      wabaId: randomUUID(),
      displayName: 'Foreign account',
      encryptedAccessToken: 'synthetic-unused',
    },
  ]);
  await db.insert(whatsAppTemplates).values([
    {
      id: waTemplateId,
      tenantId,
      businessAccountId: waAccountId,
      name: 'scope_one',
      category: 'UTILITY',
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: secondWaTemplateId,
      tenantId,
      businessAccountId: waAccountId,
      name: 'scopeXtwo',
      category: 'UTILITY',
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenWaTemplateId,
      tenantId,
      businessAccountId: waAccountId,
      name: 'hidden_scope',
      category: 'UTILITY',
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
    {
      id: foreignWaTemplateId,
      tenantId: foreignWaTenantId,
      businessAccountId: foreignWaAccountId,
      name: 'foreign_scope',
      category: 'UTILITY',
    },
  ]);
  await db.insert(whatsAppCampaigns).values([
    {
      id: waCampaignId,
      tenantId,
      name: 'Allowed campaign',
      templateId: waTemplateId,
      phoneNumberId: 'synthetic',
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenWaCampaignId,
      tenantId,
      name: 'Hidden campaign',
      templateId: waTemplateId,
      phoneNumberId: 'synthetic',
      createdBy: userId,
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
  ]);
  await db.insert(whatsAppContacts).values([
    {
      id: waContactId,
      tenantId,
      phoneNumber: '+15550000001',
      displayName: 'Allowed contact',
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenContactId,
      tenantId,
      phoneNumber: '+15550000002',
      displayName: 'Hidden contact',
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
    { id: foreignWaContactId, tenantId: foreignWaTenantId, phoneNumber: randomUUID() },
    {
      id: hiddenContactWithoutShiftId,
      tenantId,
      phoneNumber: '+15550000003',
      createdByMemberId: memberId,
      departmentId,
      shiftId: null,
    },
  ]);
  await db.insert(whatsAppCampaignRecipients).values(
    [waCampaignId, hiddenWaCampaignId].map((campaignId) => ({
      tenantId,
      campaignId,
      contactId: waContactId,
    })),
  );
  const app = express();
  await db.insert(whatsAppConversations).values([
    {
      id: waConversationId,
      tenantId,
      phoneNumberId: 'scope-visible-phone',
      contactId: waContactId,
      assignedStaffId: userId,
      assignedMemberId: memberId,
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    },
    {
      id: hiddenWaConversationId,
      tenantId,
      phoneNumberId: 'scope-hidden-phone',
      contactId: waContactId,
      assignedStaffId: userId,
      assignedMemberId: memberId,
      createdByMemberId: memberId,
      departmentId: otherDepartmentId,
      shiftId,
    },
    {
      id: foreignWaConversationId,
      tenantId: foreignWaTenantId,
      phoneNumberId: 'scope-foreign-phone',
      contactId: foreignWaContactId,
    },
  ]);
  await db.insert(whatsAppMessages).values([
    {
      id: waMessageId,
      tenantId,
      phoneNumberId: 'scope-visible-phone',
      contactId: waContactId,
      conversationId: waConversationId,
      direction: 'INBOUND',
      messageType: 'TEXT',
      body: 'Visible message',
      providerMessageId: 'scope-visible-message',
    },
    {
      id: hiddenWaMessageId,
      tenantId,
      phoneNumberId: 'scope-hidden-phone',
      contactId: waContactId,
      conversationId: hiddenWaConversationId,
      direction: 'INBOUND',
      messageType: 'TEXT',
      body: 'Hidden message',
      providerMessageId: 'scope-hidden-message',
    },
    {
      tenantId,
      phoneNumberId: 'scope-visible-phone',
      contactId: waContactId,
      direction: 'INBOUND',
      messageType: 'TEXT',
      body: 'Orphaned legacy message',
    },
  ]);
  await db.insert(whatsAppPhoneNumbers).values([
    {
      id: scopedPhoneId,
      tenantId,
      businessAccountId: waAccountId,
      phoneNumberId: 'scope-hidden-phone',
      displayPhoneNumber: '+15550000002',
      isEnabled: true,
    },
  ]);
  await db.insert(whatsAppBusinessAccounts).values({
    id: hiddenAccountId,
    tenantId,
    wabaId: randomUUID(),
    displayName: 'Hidden account',
    encryptedAccessToken: 'synthetic-hidden',
    createdByMemberId: memberId,
    departmentId: otherDepartmentId,
    shiftId,
  });
  await db.insert(whatsAppPhoneNumbers).values({
    id: hiddenPhoneId,
    tenantId,
    businessAccountId: hiddenAccountId,
    phoneNumberId: 'scope-hidden-account-phone',
    displayPhoneNumber: '+15550000003',
    isDefault: true,
  });
  await db.insert(whatsAppUsageRecords).values([
    {
      tenantId,
      wabaId: waAccountId,
      phoneNumberId: 'scope-visible-phone',
      providerMessageId: 'scope-visible-message',
      templateCategory: 'UTILITY',
      currency: 'USD',
      estimatedCost: '2.5000',
    },
    {
      tenantId,
      wabaId: waAccountId,
      phoneNumberId: 'scope-hidden-phone',
      providerMessageId: 'scope-hidden-message',
      templateCategory: 'MARKETING',
      currency: 'USD',
      estimatedCost: '99.0000',
    },
    {
      tenantId,
      wabaId: waAccountId,
      phoneNumberId: 'scope-visible-phone',
      providerMessageId: 'scope-missing-message',
      templateCategory: 'MARKETING',
      currency: 'USD',
      estimatedCost: '999.0000',
    },
  ]);
  app.use(express.json());
  app.get(
    '/wa-consent/:id',
    requireAuth,
    requireTenant,
    requirePolicyReadContext,
    async (req, res, next) => {
      try {
        res.json(
          (await contactRepo.findConsent(tenantId, String(req.params.id), 'MARKETING')) ?? null,
        );
      } catch (error) {
        next(error);
      }
    },
  );
  app.patch(
    '/wa-phone-toggle/:id',
    requireAuth,
    requireTenant,
    requireWhatsAppPhoneTarget,
    async (req, res) => {
      res.json(await waAccountRepo.updatePhoneNumberStatus(tenantId, String(req.params.id), false));
    },
  );
  app.patch(
    '/wa-template-patch/:id',
    requireAuth,
    requireTenant,
    requireResourcePolicy({
      resource: 'whatsapp-templates',
      action: 'update',
      getTargetResource: async (req) =>
        (await waTemplateRepo.findTemplateById(tenantId, String(req.params.id))) ?? null,
    }),
    async (req, res) => {
      res.json(
        await waTemplateRepo.updateTemplate(tenantId, String(req.params.id), {
          departmentId: undefined,
          shiftId: undefined,
          components: [{ type: 'BODY', text: 'Scoped content update' }],
          updatedBy: userId,
        }),
      );
    },
  );
  app.use('/groups', groupsRouter);
  app.use('/addresses', addressesRouter);
  app.use('/search', searchRouter);
  app.use('/email-templates', emailTemplatesRouter);
  app.use('/whatsapp', whatsappRouter);
  app.get('/capabilities', requireAuth, requireTenant, getMyCapabilities);
  app.get(
    '/wa-summary/:id',
    requireAuth,
    requireTenant,
    requirePolicyReadContext,
    async (req, res) => {
      res.json(await campaignRepo.getCampaignRecipientSummary(tenantId, String(req.params.id)));
    },
  );
  app.use('/tenants/:tenantId', tenantAnalyticsRouter);
  app.get('/report-data/:id', requireAuth, requireTenant, requireReportExport, async (req, res) => {
    res.json(await listReportFileRows(req.tenant!.id));
  });
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  try {
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL app.allow_audit_purge = 'true'`);
      await tx.delete(auditLogs).where(inArray(auditLogs.tenantId, [tenantId, foreignWaTenantId]));
      await tx.delete(tenants).where(inArray(tenants.id, [tenantId, foreignWaTenantId]));
    });
    await cacheRedis.del(`analytics:overview:${tenantId}:30d`);
    await db.delete(users).where(inArray(users.id, [userId, userWithoutScopeId]));
  } finally {
    await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
  }
});

function call(path: string, accessToken = token, method = 'GET', body?: unknown) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${accessToken}`,
      'x-tenant-id': tenantId,
      'x-bff-secret': env.BFF_SHARED_SECRET,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('activity, usage and overview aggregates retain independent source scopes without sharing actor caches', async () => {
  const activityResponse = await call(`/tenants/${tenantId}/activity`);
  assert.equal(activityResponse.status, 200);
  const activity = z
    .object({ data: z.array(z.object({ summary: z.string() })) })
    .parse(await activityResponse.json());
  assert.deepEqual(
    activity.data.map((row) => row.summary),
    ['Visible activity'],
  );
  const noScope = await call(`/tenants/${tenantId}/activity`, noScopeToken);
  assert.deepEqual(z.object({ data: z.array(z.unknown()) }).parse(await noScope.json()).data, []);
  const usageResponse = await call(`/tenants/${tenantId}/usage`);
  assert.equal(usageResponse.status, 200);
  const usage = z
    .object({ data: z.array(z.object({ meter: z.string(), quantity: z.number() })) })
    .parse(await usageResponse.json());
  assert.deepEqual(usage.data, [{ meter: 'api.requests', quantity: 3 }]);
  assert.equal(
    (await call(`/tenants/${tenantId}/usage`, token, 'POST', { meter: 'api.requests' })).status,
    403,
  );
  assert.equal((await call(`/tenants/${tenantId}/activity?cursor=invalid`)).status, 400);
  await cacheRedis.set(
    `analytics:overview:${tenantId}:30d`,
    JSON.stringify({ storage: { totalBytes: 999999 } }),
    'EX',
    60,
  );
  const overviewResponse = await call(`/tenants/${tenantId}/analytics/overview`);
  assert.equal(overviewResponse.status, 200);
  const overview = z
    .object({
      data: z.object({
        storage: z.object({ fileCount: z.number(), totalBytes: z.number() }),
        recentActivity: z.array(z.object({ summary: z.string() })),
      }),
    })
    .parse(await overviewResponse.json());
  assert.equal(overview.data.storage.fileCount, 1);
  assert.equal(overview.data.storage.totalBytes, 40);
  assert.deepEqual(
    overview.data.recentActivity.map((row) => row.summary),
    ['Visible activity'],
  );
  const otherResponse = await call(`/tenants/${tenantId}/analytics/overview`, noScopeToken);
  assert.equal(otherResponse.status, 200);
  const other = z
    .object({
      data: z.object({
        storage: z.object({ totalBytes: z.number() }),
        recentActivity: z.array(z.unknown()),
      }),
    })
    .parse(await otherResponse.json());
  assert.equal(other.data.storage.totalBytes, 80);
  assert.deepEqual(other.data.recentActivity, []);
});

test('group list/count and nested routes enforce OWN + department + shift together', async () => {
  const response = await call('/groups');
  assert.equal(response.status, 200);
  const result = z
    .object({ data: z.object({ items: z.array(z.object({ id: z.string() })), total: z.number() }) })
    .parse(await response.json());
  assert.deepEqual(
    result.data.items.map((row) => row.id),
    [visibleGroupId],
  );
  assert.equal(result.data.total, 1);
  assert.equal((await call(`/groups/${hiddenGroupId}/members`)).status, 403);
  const denied = await call(`/groups/${visibleGroupId}`, token, 'PATCH', {
    departmentId: otherDepartmentId,
  });
  assert.equal(denied.status, 403);
  const [unchanged] = await db.select().from(userGroups).where(eq(userGroups.id, visibleGroupId));
  assert.equal(unchanged?.departmentId, departmentId);
});

test('members with only legacy labels receive no structured group scope', async () => {
  const response = await call('/groups', noScopeToken);
  assert.equal(response.status, 200);
  const result = z
    .object({ data: z.object({ items: z.array(z.unknown()), total: z.number() }) })
    .parse(await response.json());
  assert.equal(result.data.items.length, 0);
  assert.equal(result.data.total, 0);
});

test('address lists and detail checks agree on member + department + geographic grants', async () => {
  const response = await call(`/addresses/members/${memberId}`);
  assert.equal(response.status, 200);
  const result = z
    .object({ data: z.array(z.object({ id: z.string() })) })
    .parse(await response.json());
  assert.deepEqual(
    result.data.map((row) => row.id),
    [visibleAddressId],
  );
  assert.equal((await call(`/addresses/members/${memberId}/${hiddenAddressId}`)).status, 403);
  assert.equal((await call(`/addresses/members/${memberId}/${visibleAddressId}`)).status, 200);
});

test('default-address changes cannot silently modify a hidden default record', async () => {
  assert.equal(
    (await call(`/addresses/members/${memberId}/${visibleAddressId}/default`, token, 'POST', {}))
      .status,
    403,
  );
  const [hidden] = await db.select().from(addresses).where(eq(addresses.id, hiddenAddressId));
  assert.equal(hidden?.isDefault, true);
});

test('global group search agrees with list scope and hides legacy-only members records', async () => {
  const response = await call('/search?q=d&types=groups');
  assert.equal(response.status, 200);
  const parsed = z
    .object({
      data: z.object({
        results: z.array(z.object({ metadata: z.object({ groupId: z.string() }) })),
      }),
    })
    .parse(await response.json());
  assert.deepEqual(
    parsed.data.results.map((item) => item.metadata.groupId),
    [visibleGroupId],
  );
  const noScope = await call('/search?q=d&types=groups', noScopeToken);
  assert.equal(noScope.status, 200);
  const denied = z
    .object({ data: z.object({ results: z.array(z.unknown()) }) })
    .parse(await noScope.json());
  assert.equal(denied.data.results.length, 0);
});

test('report definitions, run history and export rows retain independent policy scopes', async () => {
  const definitions = await call(`/tenants/${tenantId}/reports/definitions`);
  assert.equal(definitions.status, 200);
  const result = z
    .object({ data: z.array(z.object({ id: z.string(), canRun: z.boolean() })) })
    .parse(await definitions.json());
  assert.deepEqual(
    result.data.map((item) => item.id),
    [visibleReportId],
  );
  assert.equal(result.data[0]?.canRun, true);
  const history = await call(`/tenants/${tenantId}/reports/runs`);
  assert.equal(history.status, 200);
  const runs = z
    .object({ data: z.array(z.object({ id: z.string(), downloadUrl: z.string().nullable() })) })
    .parse(await history.json());
  assert.deepEqual(new Set(runs.data.map((item) => item.id)), new Set([ownRunId, otherRunId]));
  assert.equal(
    runs.data.find((item) => item.id === ownRunId)?.downloadUrl,
    'https://example.test/own-export',
  );
  assert.equal(runs.data.find((item) => item.id === otherRunId)?.downloadUrl, null);
  assert.equal(
    (await call(`/tenants/${tenantId}/reports/definitions/${hiddenReportId}/run`, token, 'POST'))
      .status,
    403,
  );
  const exportRows = await call(`/report-data/${visibleReportId}`);
  assert.equal(exportRows.status, 200);
  assert.deepEqual(
    z
      .array(z.object({ id: z.string() }))
      .parse(await exportRows.json())
      .map((item) => item.id),
    [ownFileId],
  );
  await invalidateAuthorizationCache(tenantId);
  const changed = z
    .object({ data: z.array(z.object({ downloadUrl: z.string().nullable() })) })
    .parse(await (await call(`/tenants/${tenantId}/reports/runs`)).json());
  assert.ok(changed.data.every((item) => item.downloadUrl === null));
});

test('email template lists, counts, versions and search share scope; denied edits roll back snapshots', async () => {
  const list = await call('/email-templates');
  assert.equal(list.status, 200);
  const parsed = z
    .object({
      data: z.object({
        templates: z.array(
          z.object({ id: z.string(), canUpdate: z.boolean(), canDelete: z.boolean() }),
        ),
        total: z.number(),
      }),
    })
    .parse(await list.json());
  assert.deepEqual(
    parsed.data.templates.map((item) => item.id),
    [ownTemplateId],
  );
  assert.equal(parsed.data.total, 1);
  assert.equal(parsed.data.templates[0]?.canUpdate, true);
  assert.equal(parsed.data.templates[0]?.canDelete, false);
  assert.equal((await call(`/email-templates/${hiddenTemplateId}/versions`)).status, 403);
  assert.equal(
    (
      await call(`/email-templates/${ownTemplateId}/test-send`, token, 'POST', {
        to: 'nobody@example.test',
      })
    ).status,
    403,
  );
  const search = z
    .object({
      data: z.object({
        results: z.array(z.object({ metadata: z.object({ templateId: z.string() }) })),
      }),
    })
    .parse(await (await call('/search?q=template&types=templates')).json());
  assert.deepEqual(
    search.data.results.map((item) => item.metadata.templateId),
    [ownTemplateId],
  );
  const denied = await call(`/email-templates/${ownTemplateId}`, token, 'PUT', {
    departmentId: otherDepartmentId,
    subject: 'Denied edit',
  });
  assert.equal(denied.status, 403);
  const [unchanged] = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.id, ownTemplateId));
  assert.equal(unchanged?.subject, 'Allowed');
  assert.equal(unchanged?.currentVersion, 2);
  const versions = await db
    .select()
    .from(emailTemplateVersions)
    .where(eq(emailTemplateVersions.templateId, ownTemplateId));
  assert.equal(versions.length, 1);
  const allowed = await call(`/email-templates/${ownTemplateId}`, token, 'PUT', {
    subject: 'Allowed edit',
  });
  assert.equal(allowed.status, 200);
  const [updated] = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.id, ownTemplateId));
  assert.equal(updated?.currentVersion, 3);
  assert.equal(updated?.updatedByMemberId, memberId);
});

test('WhatsApp templates scope pagination totals, action flags, detail reads and proposed edits', async () => {
  const response = await call('/whatsapp/templates?limit=1');
  assert.equal(response.status, 200);
  const result = z
    .object({
      data: z.object({
        items: z.array(
          z.object({
            id: z.string(),
            canUpdate: z.boolean(),
            canDelete: z.boolean(),
            canSubmit: z.boolean(),
          }),
        ),
        total: z.number(),
      }),
    })
    .parse(await response.json());
  assert.equal(result.data.items.length, 1);
  assert.equal(result.data.total, 2);
  assert.equal(result.data.items[0]?.canUpdate, true);
  assert.equal(result.data.items[0]?.canDelete, false);
  assert.equal(result.data.items[0]?.canSubmit, false);
  const escaped = z
    .object({ data: z.object({ items: z.array(z.object({ id: z.string() })), total: z.number() }) })
    .parse(await (await call('/whatsapp/templates?search=scope_')).json());
  assert.deepEqual(
    escaped.data.items.map((item) => item.id),
    [waTemplateId],
  );
  assert.equal(escaped.data.total, 1);
  assert.equal((await call(`/whatsapp/templates/${hiddenWaTemplateId}`)).status, 403);
  assert.equal((await call(`/whatsapp/templates/${foreignWaTemplateId}`)).status, 404);
  assert.equal(
    (await call(`/whatsapp/templates/${waTemplateId}/submit`, token, 'POST')).status,
    403,
  );
  assert.equal((await call('/whatsapp/templates/sync', token, 'POST')).status, 403);
  assert.equal(
    (
      await call(`/whatsapp/templates/${waTemplateId}`, token, 'PATCH', {
        departmentId: otherDepartmentId,
      })
    ).status,
    403,
  );
  const [unchanged] = await db
    .select()
    .from(whatsAppTemplates)
    .where(eq(whatsAppTemplates.id, waTemplateId));
  assert.equal(unchanged?.departmentId, departmentId);
  const capabilities = z
    .object({
      data: z.object({ pbac: z.object({ 'whatsapp-templates': z.object({ sync: z.boolean() }) }) }),
    })
    .parse(await (await call('/capabilities')).json());
  assert.equal(capabilities.data.pbac['whatsapp-templates'].sync, false);
  assert.equal((await call('/whatsapp/templates?limit=-1')).status, 400);
  const ordinaryUpdate = await call(`/wa-template-patch/${waTemplateId}`, token, 'PATCH', {});
  assert.equal(ordinaryUpdate.status, 200);
  const updatedScope = z
    .object({ departmentId: z.string(), shiftId: z.string() })
    .parse(await ordinaryUpdate.json());
  assert.equal(updatedScope.departmentId, departmentId);
  assert.equal(updatedScope.shiftId, shiftId);
});

test('WhatsApp campaign recipients and aggregates inherit parent scope and reject cross-tenant contacts', async () => {
  const response = await call('/whatsapp/campaigns');
  assert.equal(response.status, 200);
  const campaigns = z
    .object({ data: z.array(z.object({ id: z.string(), canManage: z.boolean() })) })
    .parse(await response.json());
  assert.deepEqual(
    campaigns.data.map((item) => item.id),
    [waCampaignId],
  );
  assert.equal(campaigns.data[0]?.canManage, true);
  assert.equal(
    (await call(`/whatsapp/campaigns/${hiddenWaCampaignId}/schedule`, token, 'POST', {})).status,
    403,
  );
  const visible = z
    .object({ total: z.number() })
    .parse(await (await call(`/wa-summary/${waCampaignId}`)).json());
  const hidden = z
    .object({ total: z.number() })
    .parse(await (await call(`/wa-summary/${hiddenWaCampaignId}`)).json());
  assert.equal(visible.total, 1);
  assert.equal(hidden.total, 0);
  await assert.rejects(
    () =>
      db
        .insert(whatsAppCampaignRecipients)
        .values({ tenantId, campaignId: waCampaignId, contactId: foreignWaContactId }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'WhatsAppCampaignRecipient_tenant_contact_fk',
  );
});

test('campaign creation requires independent template read RBAC before invoking its source workflow', async () => {
  const [permission] = await db
    .select()
    .from(permissions)
    .where(eq(permissions.key, 'whatsapp:template:read'));
  assert.ok(permission);
  await db
    .delete(rolePermissions)
    .where(
      and(eq(rolePermissions.roleId, roleId), eq(rolePermissions.permissionId, permission.id)),
    );
  await invalidateAuthorizationCache(tenantId);
  try {
    const response = await call('/whatsapp/campaigns', token, 'POST', {
      name: 'Denied source',
      templateId: waTemplateId,
      recipients: [{ phoneNumber: '+15550000001' }],
    });
    assert.equal(response.status, 403);
    const rows = await db
      .select()
      .from(whatsAppCampaigns)
      .where(
        and(eq(whatsAppCampaigns.tenantId, tenantId), eq(whatsAppCampaigns.name, 'Denied source')),
      );
    assert.equal(rows.length, 0);
  } finally {
    await db.insert(rolePermissions).values({ roleId, permissionId: permission.id });
    await invalidateAuthorizationCache(tenantId);
  }
});

test('conversation scope protects message history, proposed assignments and direct outbound sends', async () => {
  const response = await call('/whatsapp/conversations');
  assert.equal(response.status, 200);
  const conversations = z
    .object({
      data: z.array(z.object({ id: z.string(), canReply: z.boolean(), canAssign: z.boolean() })),
    })
    .parse(await response.json());
  assert.deepEqual(conversations.data, [
    { id: waConversationId, canReply: false, canAssign: true },
  ]);
  const messages = z
    .object({ data: z.array(z.object({ id: z.string() })) })
    .parse(await (await call('/whatsapp/messages')).json());
  assert.deepEqual(messages.data, [{ id: waMessageId }]);
  assert.equal((await call(`/whatsapp/messages/${hiddenWaMessageId}`)).status, 404);
  assert.equal(
    (await call(`/whatsapp/conversations/${hiddenWaConversationId}/messages`)).status,
    403,
  );
  assert.equal(
    (
      await call(`/whatsapp/conversations/${waConversationId}/reply`, token, 'POST', {
        text: 'Denied',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call('/whatsapp/messages/text', token, 'POST', {
        phoneNumberId: 'scope-hidden-phone',
        to: '+15550000001',
        text: 'Denied',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call(`/whatsapp/conversations/${waConversationId}/assignment`, token, 'PATCH', {
        staffId: userWithoutScopeId,
      })
    ).status,
    403,
  );
  const [unchanged] = await db
    .select()
    .from(whatsAppConversations)
    .where(eq(whatsAppConversations.id, waConversationId));
  assert.equal(unchanged?.assignedMemberId, memberId);
  assert.equal(unchanged?.assignedStaffId, userId);
  assert.equal((await call('/whatsapp/conversations?status=invalid')).status, 400);
  assert.equal((await call('/whatsapp/messages?limit=-1')).status, 400);
});

test('WhatsApp usage lists and currency/category aggregates inherit message and conversation visibility', async () => {
  const response = await call('/whatsapp/usage/summary');
  assert.equal(response.status, 200);
  const summary = z
    .object({
      data: z.object({
        totalMessages: z.number(),
        estimatedCostByCurrency: z.array(
          z.object({ currency: z.string(), estimatedCost: z.string() }),
        ),
        categoryBreakdown: z.array(z.object({ category: z.string(), count: z.number() })),
      }),
    })
    .parse(await response.json());
  assert.equal(summary.data.totalMessages, 1);
  assert.equal(Number(summary.data.estimatedCostByCurrency[0]?.estimatedCost), 2.5);
  assert.deepEqual(summary.data.categoryBreakdown, [{ category: 'UTILITY', count: 1 }]);
  const records = z
    .object({ data: z.array(z.object({ providerMessageId: z.string() })) })
    .parse(await (await call('/whatsapp/usage/messages')).json());
  assert.deepEqual(records.data, [{ providerMessageId: 'scope-visible-message' }]);
  const noScope = z
    .object({ data: z.object({ totalMessages: z.number() }) })
    .parse(await (await call('/whatsapp/usage/summary', noScopeToken)).json());
  assert.equal(noScope.data.totalMessages, 0);
  assert.equal((await call('/whatsapp/usage/messages?limit=-1')).status, 400);
});

test('legacy WhatsApp resource aliases preserve explicit denies against new scoped grants', async () => {
  const [deny] = await db
    .insert(policies)
    .values({
      tenantId,
      name: 'Legacy template deny',
      resource: 'whatsapp_templates',
      action: 'update',
      effect: 'deny',
      conditions: { always: true },
    })
    .returning();
  assert.ok(deny);
  await db.insert(rolePolicies).values({ tenantId, roleId, policyId: deny.id });
  await invalidateAuthorizationCache(tenantId);
  try {
    const response = await call(`/whatsapp/templates/${waTemplateId}`);
    assert.equal(response.status, 200);
    const template = z
      .object({ data: z.object({ canUpdate: z.boolean() }) })
      .parse(await response.json());
    assert.equal(template.data.canUpdate, false);
    assert.equal(
      (await call(`/wa-template-patch/${waTemplateId}`, token, 'PATCH', {})).status,
      403,
    );
  } finally {
    await db.delete(rolePolicies).where(eq(rolePolicies.policyId, deny.id));
    await db.delete(policies).where(eq(policies.id, deny.id));
    await invalidateAuthorizationCache(tenantId);
  }
});

test('message parent references reject cross-tenant links and clear only the conversation on parent deletion', async () => {
  await assert.rejects(
    db.insert(whatsAppMessages).values({
      tenantId,
      contactId: waContactId,
      phoneNumberId: 'scope-visible-phone',
      conversationId: foreignWaConversationId,
      direction: 'INBOUND',
      messageType: 'TEXT',
    }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'WhatsAppMessage_tenant_conversation_fk',
  );
  await db.delete(whatsAppConversations).where(eq(whatsAppConversations.id, waConversationId));
  const [message] = await db
    .select()
    .from(whatsAppMessages)
    .where(eq(whatsAppMessages.id, waMessageId));
  assert.equal(message?.tenantId, tenantId);
  assert.equal(message?.conversationId, null);
  assert.equal((await call(`/whatsapp/messages/${waMessageId}`)).status, 404);
});

test('account and phone reads/mutations inherit organization scope and cannot clear a hidden default', async () => {
  const accountResponse = await call('/whatsapp/accounts');
  assert.equal(accountResponse.status, 200);
  const account = z
    .object({ data: z.object({ id: z.string(), canManage: z.boolean() }) })
    .parse(await accountResponse.json());
  assert.equal(account.data.id, waAccountId);
  assert.equal(account.data.canManage, true);
  const publicResponse = await (await call('/whatsapp/accounts')).text();
  assert.equal(publicResponse.includes('encryptedAccessToken'), false);
  const phones = z
    .object({ data: z.array(z.object({ id: z.string(), canManage: z.boolean() })) })
    .parse(await (await call('/whatsapp/phone-numbers')).json());
  assert.deepEqual(phones.data, [{ id: scopedPhoneId, canManage: true }]);
  assert.equal((await call(`/whatsapp/accounts/${hiddenAccountId}`, token, 'DELETE')).status, 403);
  assert.equal(
    (await call(`/whatsapp/phone-numbers/${hiddenPhoneId}`, token, 'PATCH', { isEnabled: false }))
      .status,
    403,
  );
  assert.equal(
    (
      await call(`/whatsapp/phone-numbers/${scopedPhoneId}`, token, 'PATCH', {
        isDefault: true,
        isEnabled: false,
      })
    ).status,
    403,
  );
  const [stillDefault] = await db
    .select()
    .from(whatsAppPhoneNumbers)
    .where(eq(whatsAppPhoneNumbers.id, hiddenPhoneId));
  const [unchanged] = await db
    .select()
    .from(whatsAppPhoneNumbers)
    .where(eq(whatsAppPhoneNumbers.id, scopedPhoneId));
  assert.equal(stillDefault?.isDefault, true);
  assert.equal(unchanged?.isDefault, false);
  assert.equal(unchanged?.isEnabled, true);
  const update = await call(`/wa-phone-toggle/${scopedPhoneId}`, token, 'PATCH', {});
  assert.equal(update.status, 200);
  assert.equal(z.object({ isEnabled: z.boolean() }).parse(await update.json()).isEnabled, false);
  assert.equal((await call('/whatsapp/accounts/not-a-uuid', token, 'DELETE')).status, 400);
  await assert.rejects(
    db.insert(whatsAppPhoneNumbers).values({
      tenantId,
      businessAccountId: foreignWaAccountId,
      phoneNumberId: randomUUID(),
      displayPhoneNumber: '+15550009999',
    }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'WhatsAppPhoneNumber_tenant_account_fk',
  );
});

test('account creation policy does not authorize updates to existing accounts', async () => {
  const [updatePolicy] = await db
    .select()
    .from(policies)
    .where(
      and(
        eq(policies.tenantId, tenantId),
        eq(policies.resource, 'whatsapp-accounts'),
        eq(policies.action, 'update'),
      ),
    );
  assert.ok(updatePolicy);
  await db
    .delete(rolePolicies)
    .where(and(eq(rolePolicies.roleId, roleId), eq(rolePolicies.policyId, updatePolicy.id)));
  await invalidateAuthorizationCache(tenantId);
  try {
    const response = await call('/whatsapp/onboarding/session', token, 'POST', {
      wabaId: 'new-policy-waba',
    });
    assert.equal(response.status, 201);
    const session = z
      .object({ data: z.object({ state: z.string() }) })
      .parse(await response.json());
    await redis.del(`whatsapp:onboard:nonce:${session.data.state}`);
    assert.equal((await call(`/whatsapp/accounts/${waAccountId}`, token, 'DELETE')).status, 403);
    const account = z
      .object({ data: z.object({ canManage: z.boolean() }) })
      .parse(await (await call('/whatsapp/accounts')).json());
    assert.equal(account.data.canManage, false);
  } finally {
    await db.insert(rolePolicies).values({ tenantId, roleId, policyId: updatePolicy.id });
    await invalidateAuthorizationCache(tenantId);
  }
});

test('hidden opt-outs fail closed and explicit denies override contact read allows', async () => {
  await db
    .insert(whatsAppContactConsents)
    .values({ tenantId, contactId: hiddenContactId, purpose: 'MARKETING', status: 'OPTED_OUT' });
  assert.equal((await call(`/wa-consent/${hiddenContactId}`)).status, 403);
  const [denial] = await db
    .insert(policies)
    .values({
      tenantId,
      name: 'Contact deny',
      resource: 'whatsapp-contacts',
      action: 'read',
      effect: 'deny',
      conditions: { all: [{ attribute: 'resource.id', operator: '$eq', value: waContactId }] },
    })
    .returning();
  assert.ok(denial);
  await db.insert(rolePolicies).values({ tenantId, roleId, policyId: denial.id });
  await invalidateAuthorizationCache(tenantId);
  try {
    const list = await call('/whatsapp/contacts');
    assert.deepEqual(z.object({ data: z.array(z.unknown()) }).parse(await list.json()).data, []);
    assert.equal((await call(`/whatsapp/contacts/${waContactId}`)).status, 403);
    assert.equal((await call(`/wa-consent/${waContactId}`)).status, 403);
    // update-consent remains independent; its response must not reveal unreadable prior metadata.
    const update = await call(`/whatsapp/contacts/${waContactId}/consent`, token, 'PATCH', {
      purpose: 'MARKETING',
      status: 'OPTED_OUT',
    });
    assert.equal(update.status, 200);
    assert.deepEqual(
      z.object({ data: z.record(z.string(), z.unknown()) }).parse(await update.json()).data,
      { contactId: waContactId, purpose: 'MARKETING', status: 'OPTED_OUT' },
    );
  } finally {
    await db.delete(rolePolicies).where(eq(rolePolicies.policyId, denial.id));
    await db.delete(policies).where(eq(policies.id, denial.id));
    await invalidateAuthorizationCache(tenantId);
  }
});

test('phone update responses require independent read RBAC and policy scope', async () => {
  const [readPolicy] = await db
    .select()
    .from(policies)
    .where(
      and(
        eq(policies.tenantId, tenantId),
        eq(policies.resource, 'whatsapp-accounts'),
        eq(policies.action, 'read'),
      ),
    );
  const [readPermission] = await db
    .select()
    .from(permissions)
    .where(eq(permissions.key, 'whatsapp:phone-number:read'));
  assert.ok(readPolicy && readPermission);
  await db
    .delete(rolePolicies)
    .where(and(eq(rolePolicies.roleId, roleId), eq(rolePolicies.policyId, readPolicy.id)));
  await invalidateAuthorizationCache(tenantId);
  try {
    const response = await call(`/whatsapp/phone-numbers/${scopedPhoneId}`, token, 'PATCH', {});
    assert.equal(response.status, 200);
    assert.deepEqual(
      z.object({ data: z.array(z.unknown()) }).parse(await response.json()).data,
      [],
    );
  } finally {
    await db.insert(rolePolicies).values({ tenantId, roleId, policyId: readPolicy.id });
    await invalidateAuthorizationCache(tenantId);
  }
  await db
    .delete(rolePermissions)
    .where(
      and(eq(rolePermissions.roleId, roleId), eq(rolePermissions.permissionId, readPermission.id)),
    );
  await invalidateAuthorizationCache(tenantId);
  try {
    const response = await call(`/whatsapp/phone-numbers/${scopedPhoneId}`, token, 'PATCH', {});
    assert.equal(response.status, 200);
    assert.deepEqual(
      z.object({ data: z.array(z.unknown()) }).parse(await response.json()).data,
      [],
    );
  } finally {
    await db.insert(rolePermissions).values({ roleId, permissionId: readPermission.id });
    await invalidateAuthorizationCache(tenantId);
  }
});
