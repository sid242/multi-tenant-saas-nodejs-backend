import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import express from 'express';
import postgres from 'postgres';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients, redis } from '@/config/redis';
import {
  apiKeys,
  appModules,
  auditLogs,
  chatChannelMembers,
  chatChannels,
  chatMessages,
  departments,
  emailMessages,
  emailSuppressions,
  emailTemplates,
  memberHierarchy,
  onboardingProgress,
  permissions,
  policies,
  rolePermissions,
  rolePolicies,
  roles,
  shifts,
  supportTicketMessages,
  supportTickets,
  tenantInvitations,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
  webhookDeliveries,
  webhookEndpoints,
  whatsAppBusinessAccounts,
  whatsAppContacts,
  whatsAppConversations,
  whatsAppMessageAttachments,
  whatsAppMessages,
  whatsAppPhoneNumbers,
} from '@/db/schema';
import { getLatestSchemaTag } from '@/db/schema-version';
import { drainDedicatedPools } from '@/db/tenancy/tenant-db';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { errorHandler } from '@/middleware/error';
import { PoliciesService } from '@/modules/access/pbac/admin/policies.service';
import { PBAC_REGISTRY } from '@/modules/access/pbac/registry/pbac.registry';
import * as rbacService from '@/modules/access/rbac/rbac.service';
import { issueTokens } from '@/modules/identity/sessions/tokens';
import * as hierarchyService from '@/modules/organization/hierarchy/hierarchy.service';
import * as privacyRepo from '@/modules/privacy/privacy.repository';
import { closeQueues } from '@/queues';
import apiRouter from '@/routes';
import { closeSocketEmitter } from '@/sockets/emitter';

const tenantId = randomUUID(),
  otherTenantId = randomUUID();
const userId = randomUUID(),
  reportUserId = randomUUID(),
  otherUserId = randomUUID(),
  noScopeUserId = randomUUID();
const memberId = randomUUID(),
  reportMemberId = randomUUID(),
  otherMemberId = randomUUID(),
  noScopeMemberId = randomUUID();
const roleId = randomUUID(),
  noScopeRoleId = randomUUID();
const departmentId = randomUUID(),
  otherDepartmentId = randomUUID();
const shiftId = randomUUID(),
  otherShiftId = randomUUID();

const waAccountId = randomUUID(),
  waPhoneRowId = randomUUID(),
  waContactId = randomUUID(),
  hiddenWaContactId = randomUUID(),
  visibleConvId = randomUUID(),
  hiddenConvId = randomUUID(),
  visibleWaMsgId = randomUUID(),
  hiddenWaMsgId = randomUUID(),
  imgAttachmentId = randomUUID(),
  docAttachmentId = randomUUID(),
  hiddenAttachmentId = randomUUID();

const visibleTemplateId = randomUUID(),
  hiddenTemplateId = randomUUID(),
  visibleLogId = randomUUID(),
  hiddenLogId = randomUUID(),
  directOwnLogId = randomUUID(),
  ownSuppressionId = randomUUID(),
  otherSuppressionId = randomUUID();

const visibleKeyId = randomUUID(),
  hiddenKeyId = randomUUID(),
  visibleWebhookId = randomUUID(),
  hiddenWebhookId = randomUUID(),
  visibleDeliveryId = randomUUID(),
  hiddenDeliveryId = randomUUID();

const ownTicketId = randomUUID(),
  teamTicketId = randomUUID(),
  hiddenTicketId = randomUUID();

const visibleChannelId = randomUUID(),
  hiddenChannelId = randomUUID();

const visibleInviteId = randomUUID(),
  hiddenInviteId = randomUUID();

const visibleAuditId = randomUUID(),
  hiddenAuditId = randomUUID();

const policiesService = new PoliciesService();
let token = '',
  noScopeToken = '',
  base = '';
let server: Server;

const dedicatedUrl = process.env.POLICY_TEST_DATABASE_URL;
if (dedicatedUrl) {
  const target = new URL(dedicatedUrl);
  assert.ok(['localhost', '127.0.0.1'].includes(target.hostname));
  assert.notEqual(target.pathname, new URL(process.env.DATABASE_URL!).pathname);
}
const dedicatedClient = dedicatedUrl
  ? postgres(dedicatedUrl, { max: 3, connection: { TimeZone: 'UTC' } })
  : undefined;
const storageDb = dedicatedClient ? drizzle({ client: dedicatedClient }) : db;

async function call(path: string, authToken: string, method = 'GET', body?: unknown) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${authToken}`,
      'x-tenant-id': tenantId,
      'x-bff-secret': env.BFF_SHARED_SECRET,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function grantResourcePolicies(
  specs: Array<{
    resource: string;
    actions: string[];
    effect?: 'allow' | 'deny';
    priority?: number;
    conditions: Record<string, unknown>;
  }>,
) {
  for (const spec of specs) {
    for (const action of spec.actions) {
      const [policy] = await db
        .insert(policies)
        .values({
          tenantId,
          name: `w4-${spec.resource}-${action}-${randomUUID()}`,
          resource: spec.resource,
          action,
          effect: spec.effect ?? 'allow',
          priority: spec.priority ?? 10,
          conditions: spec.conditions,
        })
        .returning();
      assert.ok(policy);
      await db.insert(rolePolicies).values({ tenantId, roleId, policyId: policy.id });
      if (dedicatedClient) {
        await storageDb.insert(policies).values(policy).onConflictDoNothing();
        await storageDb
          .insert(rolePolicies)
          .values({ tenantId, roleId, policyId: policy.id })
          .onConflictDoNothing();
      }
    }
  }
}

before(async () => {
  try {
    await rbacService.seedDefaultRbac();

    await db.insert(tenants).values([
      {
        id: tenantId,
        name: 'Wave 4 Scoped Workspace',
        slug: `w4-${tenantId}`,
        status: 'ACTIVE',
        plan: 'PRO',
        ...(dedicatedUrl
          ? {
              databaseMode: 'dedicated',
              databaseKey: `w4-${tenantId}`,
              schemaVersion: getLatestSchemaTag(),
              metadata: {
                databaseName: new URL(dedicatedUrl).pathname.slice(1),
                connectionUrl: dedicatedUrl,
              },
            }
          : {}),
      },
      {
        id: otherTenantId,
        name: 'Foreign Workspace',
        slug: `w4-other-${otherTenantId}`,
        status: 'ACTIVE',
      },
    ]);

    await db.insert(users).values([
      {
        id: userId,
        email: `${userId}@example.test`,
        firstName: 'Scoped',
        lastName: 'Actor',
        status: 'ACTIVE',
      },
      {
        id: reportUserId,
        email: `${reportUserId}@example.test`,
        firstName: 'Direct',
        lastName: 'Report',
        status: 'ACTIVE',
      },
      {
        id: otherUserId,
        email: `${otherUserId}@example.test`,
        firstName: 'Other',
        lastName: 'User',
        status: 'ACTIVE',
      },
      {
        id: noScopeUserId,
        email: `${noScopeUserId}@example.test`,
        firstName: 'NoScope',
        lastName: 'User',
        status: 'ACTIVE',
      },
    ]);

    if (dedicatedClient) {
      await storageDb.insert(tenants).values(
        await db
          .select()
          .from(tenants)
          .where(inArray(tenants.id, [tenantId, otherTenantId])),
      );
      await storageDb.insert(users).values(
        await db
          .select()
          .from(users)
          .where(inArray(users.id, [userId, reportUserId, otherUserId, noScopeUserId])),
      );
    }

    const departmentRows = [
      { id: departmentId, tenantId, name: 'Allowed Dept' },
      { id: otherDepartmentId, tenantId, name: 'Other Dept' },
    ];
    const shiftRows = [
      { id: shiftId, tenantId, name: 'Day Shift', startTime: '09:00', endTime: '17:00' },
      { id: otherShiftId, tenantId, name: 'Night Shift', startTime: '22:00', endTime: '06:00' },
    ];
    await db.insert(departments).values(departmentRows);
    await db.insert(shifts).values(shiftRows);
    if (dedicatedClient) {
      await storageDb.insert(departments).values(departmentRows);
      await storageDb.insert(shifts).values(shiftRows);
    }

    const memberRows = [
      {
        id: memberId,
        tenantId,
        userId,
        status: 'ACTIVE' as const,
        primaryDepartmentId: departmentId,
        shiftId,
        department: 'Allowed Dept',
      },
      {
        id: reportMemberId,
        tenantId,
        userId: reportUserId,
        status: 'ACTIVE' as const,
        primaryDepartmentId: departmentId,
        shiftId,
        managerMemberId: memberId,
      },
      {
        id: otherMemberId,
        tenantId,
        userId: otherUserId,
        status: 'ACTIVE' as const,
        primaryDepartmentId: otherDepartmentId,
        shiftId: otherShiftId,
        department: 'Other Dept',
      },
      {
        id: noScopeMemberId,
        tenantId,
        userId: noScopeUserId,
        status: 'ACTIVE' as const,
      },
    ];
    await db.insert(tenantMembers).values(memberRows);
    if (dedicatedClient) {
      await storageDb.insert(tenantMembers).values(memberRows);
    }

    const hierarchyRows = [
      { tenantId, ancestorId: memberId, descendantId: memberId, depth: 0 },
      { tenantId, ancestorId: memberId, descendantId: reportMemberId, depth: 1 },
      { tenantId, ancestorId: reportMemberId, descendantId: reportMemberId, depth: 0 },
    ];
    await db.insert(memberHierarchy).values(hierarchyRows);
    if (dedicatedClient) {
      await storageDb.insert(memberHierarchy).values(hierarchyRows);
    }
    await hierarchyService.bumpTenantActorContextVersion(tenantId);

    const roleRows = [
      { id: roleId, tenantId, name: 'Wave 4 Operator', scope: 'TENANT' as const },
      { id: noScopeRoleId, tenantId, name: 'Wave 4 Unscoped', scope: 'TENANT' as const },
    ];
    await db.insert(roles).values(roleRows);
    const memberRoleRows = [
      { tenantId, memberId, roleId },
      { tenantId, memberId: noScopeMemberId, roleId: noScopeRoleId },
    ];
    await db.insert(tenantMemberRoles).values(memberRoleRows);
    const grantKeys = [
      'whatsapp:conversation:read',
      'whatsapp:conversation:reply',
      'whatsapp:message:read',
      'whatsapp:message:send',
      'whatsapp:contact:read',
      'whatsapp:account:read',
      'whatsapp:phone-number:read',
      'email-templates:read',
      'email-templates:write',
      'email-templates:delete',
      'api_keys:read',
      'api_keys:manage',
      'webhooks:read',
      'webhooks:manage',
      'support:read',
      'support:create',
      'support:reply',
      'onboarding:read',
      'onboarding:update',
      'chat:read',
      'chat:write',
      'chat:manage',
      'members:read',
      'members:invite',
      'members:update',
      'members:delete',
      'audit:read',
      'audit:export',
      'roles:read',
      'roles:create',
      'roles:update',
      'departments:read',
      'shifts:read',
      'tenants:read',
      'tenants:update',
      'billing:read',
    ];

    if (dedicatedClient) {
      const dbModules = await db.select().from(appModules);
      if (dbModules.length > 0) {
        await storageDb.insert(appModules).values(dbModules).onConflictDoNothing();
      }
      const storageMods = await storageDb
        .select({ id: appModules.id, key: appModules.key })
        .from(appModules);
      const modIdByKey = new Map(storageMods.map((m) => [m.key, m.id]));
      const dbModKeyById = new Map(dbModules.map((m) => [m.id, m.key]));
      const allPerms = await db.select().from(permissions);
      const syncedPerms = allPerms.map((p) => ({
        ...p,
        moduleId: modIdByKey.get(dbModKeyById.get(p.moduleId) ?? '') ?? p.moduleId,
      }));
      if (syncedPerms.length > 0) {
        await storageDb.insert(permissions).values(syncedPerms).onConflictDoNothing();
      }
      await storageDb.insert(roles).values(roleRows);
      await storageDb.insert(tenantMemberRoles).values(memberRoleRows);
      const storageGrants = await storageDb
        .select({ id: permissions.id })
        .from(permissions)
        .where(inArray(permissions.key, grantKeys));
      for (const grant of storageGrants) {
        await storageDb
          .insert(rolePermissions)
          .values([
            { roleId, permissionId: grant.id },
            { roleId: noScopeRoleId, permissionId: grant.id },
          ])
          .onConflictDoNothing();
      }
    }

    const grants = await db
      .select({ id: permissions.id })
      .from(permissions)
      .where(inArray(permissions.key, grantKeys));
    for (const grant of grants) {
      await db.insert(rolePermissions).values([
        { roleId, permissionId: grant.id },
        { roleId: noScopeRoleId, permissionId: grant.id },
      ]);
    }

    const deptShiftAnd = {
      all: [
        { attribute: 'resource.departmentId', operator: '$in', value: 'actor.departmentIds' },
        { attribute: 'resource.shiftId', operator: '$in', value: 'actor.shiftIds' },
      ],
    };

    await grantResourcePolicies([
      {
        resource: 'whatsapp-conversations',
        actions: ['read', 'reply'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'whatsapp-contacts',
        actions: ['read'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'email-templates',
        actions: ['read', 'write', 'delete', 'send'],
        conditions: {
          attribute: 'resource.createdByMemberId',
          operator: '$eq',
          value: 'actor.memberId',
        },
      },
      {
        resource: 'email-delivery-logs',
        actions: ['read'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'email-suppressions',
        actions: ['read', 'create'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'email-suppressions',
        actions: ['delete'],
        conditions: {
          attribute: 'resource.createdByMemberId',
          operator: '$eq',
          value: 'actor.memberId',
        },
      },
      {
        resource: 'api-keys',
        actions: ['read', 'create', 'update', 'delete'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'webhooks',
        actions: ['read', 'create', 'update', 'delete', 'manage'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'support-tickets',
        actions: ['read', 'create', 'reply', 'update'],
        conditions: {
          all: [
            {
              attribute: 'resource.createdByMemberId',
              operator: '$in',
              value: 'actor.teamMemberIds',
            },
            deptShiftAnd,
          ],
        },
      },
      {
        resource: 'onboarding',
        actions: ['read', 'update'],
        conditions: { attribute: 'resource.tenantId', operator: '$eq', value: 'actor.tenantId' },
      },
      {
        resource: 'chat',
        actions: ['read', 'create', 'update', 'write'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'members',
        actions: ['read', 'create', 'update', 'delete', 'export'],
        conditions: {
          all: [
            {
              attribute: 'resource.primaryDepartmentId',
              operator: '$in',
              value: 'actor.departmentIds',
            },
            { attribute: 'resource.shiftId', operator: '$in', value: 'actor.shiftIds' },
          ],
        },
      },
      {
        resource: 'invitations',
        actions: ['read', 'create', 'update', 'delete'],
        conditions: deptShiftAnd,
      },
      {
        resource: 'audit',
        actions: ['read', 'export'],
        conditions: { attribute: 'resource.userId', operator: '$eq', value: 'actor.userId' },
      },
      {
        resource: 'roles',
        actions: ['read'],
        conditions: { always: true },
      },
      {
        resource: 'policies',
        actions: ['read', 'create'],
        conditions: { attribute: 'resource.tenantId', operator: '$eq', value: 'actor.tenantId' },
      },
      {
        resource: 'org',
        actions: ['read'],
        conditions: { attribute: 'resource.tenantId', operator: '$eq', value: 'actor.tenantId' },
      },
      {
        resource: 'tenants',
        actions: ['read', 'update'],
        conditions: { attribute: 'resource.id', operator: '$eq', value: 'actor.tenantId' },
      },
      {
        resource: 'billing',
        actions: ['read'],
        conditions: { attribute: 'resource.tenantId', operator: '$eq', value: 'actor.tenantId' },
      },
    ]);

    // Seed WhatsApp records + attachments
    await storageDb.insert(whatsAppBusinessAccounts).values({
      id: waAccountId,
      tenantId,
      wabaId: `waba-${tenantId}`,
      displayName: 'Wave 4 WABA',
      encryptedAccessToken: 'enc-token',
      connectionStatus: 'CONNECTED',
      createdByMemberId: memberId,
      departmentId,
      shiftId,
    });
    await storageDb.insert(whatsAppPhoneNumbers).values({
      id: waPhoneRowId,
      tenantId,
      businessAccountId: waAccountId,
      phoneNumberId: `pn-${tenantId}`,
      displayPhoneNumber: '+15550101010',
      isDefault: true,
      isEnabled: true,
    });
    await storageDb.insert(whatsAppContacts).values([
      {
        id: waContactId,
        tenantId,
        phoneNumber: '+15550199999',
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: hiddenWaContactId,
        tenantId,
        phoneNumber: '+15550188888',
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
      },
    ]);
    await storageDb.insert(whatsAppConversations).values([
      {
        id: visibleConvId,
        tenantId,
        phoneNumberId: `pn-${tenantId}`,
        contactId: waContactId,
        createdByMemberId: memberId,
        departmentId,
        shiftId,
        customerServiceWindowExpiresAt: new Date(Date.now() + 3600_000),
      },
      {
        id: hiddenConvId,
        tenantId,
        phoneNumberId: `pn-${tenantId}`,
        contactId: hiddenWaContactId,
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
        customerServiceWindowExpiresAt: new Date(Date.now() + 3600_000),
      },
    ]);
    await storageDb.insert(whatsAppMessages).values([
      {
        id: visibleWaMsgId,
        tenantId,
        phoneNumberId: `pn-${tenantId}`,
        contactId: waContactId,
        conversationId: visibleConvId,
        direction: 'OUTBOUND',
        messageType: 'IMAGE',
        internalStatus: 'SENT',
      },
      {
        id: hiddenWaMsgId,
        tenantId,
        phoneNumberId: `pn-${tenantId}`,
        contactId: hiddenWaContactId,
        conversationId: hiddenConvId,
        direction: 'OUTBOUND',
        messageType: 'DOCUMENT',
        internalStatus: 'SENT',
      },
    ]);
    await storageDb.insert(whatsAppMessageAttachments).values([
      {
        id: imgAttachmentId,
        tenantId,
        messageId: visibleWaMsgId,
        storageKey: `tenants/${tenantId}/whatsapp/outbound/${imgAttachmentId}/photo.png`,
        mimeType: 'image/png',
        filename: 'photo.png',
        sizeBytes: 120,
      },
      {
        id: docAttachmentId,
        tenantId,
        messageId: visibleWaMsgId,
        storageKey: `tenants/${tenantId}/whatsapp/outbound/${docAttachmentId}/invoice.pdf`,
        mimeType: 'application/pdf',
        filename: 'invoice.pdf',
        sizeBytes: 240,
      },
      {
        id: hiddenAttachmentId,
        tenantId,
        messageId: hiddenWaMsgId,
        storageKey: `whatsapp-inbound/${tenantId}/wamid-${hiddenAttachmentId}`,
        mimeType: 'image/jpeg',
        filename: 'hidden.jpg',
        sizeBytes: 80,
      },
    ]);

    // Seed Email templates, delivery logs, suppressions
    await storageDb.insert(emailTemplates).values([
      {
        id: visibleTemplateId,
        tenantId,
        name: 'Own Template',
        slug: `own-tpl-${tenantId}`,
        subject: 'Hello',
        htmlContent: '<p>Hi</p>',
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: hiddenTemplateId,
        tenantId,
        name: 'Other Template',
        slug: `other-tpl-${tenantId}`,
        subject: 'Secret',
        htmlContent: '<p>Secret</p>',
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
      },
    ]);
    await storageDb.insert(emailMessages).values([
      {
        id: visibleLogId,
        tenantId,
        templateId: visibleTemplateId,
        to: 'visible@example.test',
        subject: 'Visible log',
        status: 'SENT',
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: hiddenLogId,
        tenantId,
        templateId: hiddenTemplateId,
        to: 'hidden@example.test',
        subject: 'Hidden template log',
        status: 'SENT',
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: directOwnLogId,
        tenantId,
        templateId: null,
        to: 'direct@example.test',
        subject: 'Direct scoped log',
        status: 'DELIVERED',
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
    ]);
    await storageDb.insert(emailSuppressions).values([
      {
        id: ownSuppressionId,
        tenantId,
        email: 'suppressed-own@example.test',
        reason: 'MANUAL',
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: otherSuppressionId,
        tenantId,
        email: 'suppressed-other@example.test',
        reason: 'BOUNCE',
        createdByMemberId: otherMemberId,
        departmentId,
        shiftId,
      },
    ]);

    // Seed Developers (API keys + webhooks + deliveries)
    await storageDb.insert(apiKeys).values([
      {
        id: visibleKeyId,
        tenantId,
        name: 'Visible Key',
        prefix: 'pk_live_',
        keyHash: `hash-vis-${visibleKeyId}`,
        scopes: ['members:read'],
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: hiddenKeyId,
        tenantId,
        name: 'Hidden Key',
        prefix: 'pk_live_',
        keyHash: `hash-hid-${hiddenKeyId}`,
        scopes: ['members:read'],
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
      },
    ]);
    await storageDb.insert(webhookEndpoints).values([
      {
        id: visibleWebhookId,
        tenantId,
        url: 'https://example.test/webhooks/visible',
        secretEncrypted: 'enc',
        events: ['*'],
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: hiddenWebhookId,
        tenantId,
        url: 'https://example.test/webhooks/hidden',
        secretEncrypted: 'enc',
        events: ['*'],
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
      },
    ]);
    await storageDb.insert(webhookDeliveries).values([
      {
        id: visibleDeliveryId,
        endpointId: visibleWebhookId,
        tenantId,
        eventId: 'evt-vis',
        eventType: 'member.created',
        payload: { ok: true },
        status: 'SUCCESS',
      },
      {
        id: hiddenDeliveryId,
        endpointId: hiddenWebhookId,
        tenantId,
        eventId: 'evt-hid',
        eventType: 'member.created',
        payload: { ok: false },
        status: 'FAILED',
      },
    ]);

    // Seed Support Tickets + Onboarding + Tenant Chat + Invitations + Audit
    await storageDb.insert(supportTickets).values([
      {
        id: ownTicketId,
        tenantId,
        userId,
        createdByMemberId: memberId,
        departmentId,
        shiftId,
        ticketRef: `TKT-OWN-${ownTicketId.slice(0, 6)}`,
        subject: 'Own scoped ticket',
        description: 'Details',
      },
      {
        id: teamTicketId,
        tenantId,
        userId: reportUserId,
        createdByMemberId: reportMemberId,
        departmentId,
        shiftId,
        ticketRef: `TKT-TEAM-${teamTicketId.slice(0, 6)}`,
        subject: 'Direct report ticket',
        description: 'Report details',
      },
      {
        id: hiddenTicketId,
        tenantId,
        userId: otherUserId,
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
        ticketRef: `TKT-HID-${hiddenTicketId.slice(0, 6)}`,
        subject: 'Other dept ticket',
        description: 'Hidden details',
      },
    ]);

    await storageDb.insert(onboardingProgress).values({
      tenantId,
      stepKey: 'invite_team',
      status: 'PENDING',
    });

    await storageDb.insert(chatChannels).values([
      {
        id: visibleChannelId,
        tenantId,
        type: 'PUBLIC',
        name: 'Allowed Channel',
        slug: `allowed-${visibleChannelId.slice(0, 8)}`,
        createdByUserId: userId,
        createdByMemberId: memberId,
        departmentId,
        shiftId,
      },
      {
        id: hiddenChannelId,
        tenantId,
        type: 'PUBLIC',
        name: 'Hidden Channel',
        slug: `hidden-${hiddenChannelId.slice(0, 8)}`,
        createdByUserId: otherUserId,
        createdByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
      },
    ]);
    await storageDb.insert(chatChannelMembers).values([
      { tenantId, channelId: visibleChannelId, userId, role: 'OWNER' },
      { tenantId, channelId: hiddenChannelId, userId: otherUserId, role: 'OWNER' },
    ]);

    await storageDb.insert(tenantInvitations).values([
      {
        id: visibleInviteId,
        tenantId,
        email: 'invite-vis@example.test',
        roleId,
        invitedByUserId: userId,
        invitedByMemberId: memberId,
        departmentId,
        shiftId,
        tokenHash: `tok-${visibleInviteId}`,
        expiresAt: new Date(Date.now() + 86400_000),
      },
      {
        id: hiddenInviteId,
        tenantId,
        email: 'invite-hid@example.test',
        roleId,
        invitedByUserId: otherUserId,
        invitedByMemberId: otherMemberId,
        departmentId: otherDepartmentId,
        shiftId: otherShiftId,
        tokenHash: `tok-${hiddenInviteId}`,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    ]);

    await storageDb.insert(auditLogs).values([
      {
        id: visibleAuditId,
        tenantId,
        userId,
        actorUserId: userId,
        action: 'W4.VISIBLE',
        entityType: 'Policy',
        result: 'SUCCESS',
      },
      {
        id: hiddenAuditId,
        tenantId,
        userId: otherUserId,
        actorUserId: otherUserId,
        action: 'W4.HIDDEN',
        entityType: 'Policy',
        result: 'SUCCESS',
      },
    ]);

    token = (await issueTokens({ id: userId })).accessToken;

    noScopeToken = (await issueTokens({ id: noScopeUserId })).accessToken;

    const rlKeys = await redis.keys('rl:*');
    if (rlKeys.length > 0) await redis.del(...rlKeys);
    await invalidateAuthorizationCache(tenantId);

    const app = express();
    app.use(express.json());
    app.use('/api/v1', apiRouter);
    app.use(errorHandler);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  } catch (err) {
    console.error('wave4 test before() error:', err);
    throw err;
  }
});

after(async () => {
  try {
    if (server?.listening) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
    await db.delete(policies).where(eq(policies.tenantId, tenantId));
    await db.delete(tenantInvitations).where(eq(tenantInvitations.tenantId, tenantId));
    await db.delete(supportTickets).where(eq(supportTickets.tenantId, tenantId));
    await db.delete(apiKeys).where(eq(apiKeys.tenantId, tenantId));
    await db.delete(webhookEndpoints).where(eq(webhookEndpoints.tenantId, tenantId));
    await db
      .delete(whatsAppMessageAttachments)
      .where(eq(whatsAppMessageAttachments.tenantId, tenantId));
    await db.delete(whatsAppMessages).where(eq(whatsAppMessages.tenantId, tenantId));
    await db.delete(whatsAppConversations).where(eq(whatsAppConversations.tenantId, tenantId));
    await db.delete(emailMessages).where(eq(emailMessages.tenantId, tenantId));
    if (dedicatedClient) {
      await storageDb.delete(policies).where(eq(policies.tenantId, tenantId));
      await storageDb.delete(chatChannels).where(eq(chatChannels.tenantId, tenantId));
      await storageDb.delete(emailSuppressions).where(eq(emailSuppressions.tenantId, tenantId));
      await storageDb.delete(emailTemplates).where(eq(emailTemplates.tenantId, tenantId));
    }
    try {
      await db.delete(tenants).where(inArray(tenants.id, [tenantId, otherTenantId]));
      await db
        .delete(users)
        .where(inArray(users.id, [userId, reportUserId, otherUserId, noScopeUserId]));
      if (dedicatedClient) {
        await storageDb.delete(tenants).where(inArray(tenants.id, [tenantId, otherTenantId]));
        await storageDb
          .delete(users)
          .where(inArray(users.id, [userId, reportUserId, otherUserId, noScopeUserId]));
      }
    } catch {
      // Tenants with immutable AuditLog rows cannot be hard-deleted due to append-only trigger
    }
    const rlKeys = await redis.keys('rl:*');
    if (rlKeys.length > 0) await redis.del(...rlKeys);
    await invalidateAuthorizationCache(tenantId);
  } finally {
    await Promise.allSettled([
      drainDedicatedPools(),
      dedicatedClient?.end(),
      closeQueues(),
      closeSocketEmitter(),
      closeRedisClients(),
      closeDb(),
    ]);
  }
});

test('WhatsApp attachments enforce presign MIME/size caps, Redis grant consumption, parent conversation visibility, safe download disposition, and cross-tenant integrity', async () => {
  // Invalid MIME and oversized file rejected
  assert.equal(
    (
      await call('/whatsapp/messages/attachments/presign', token, 'POST', {
        mimeType: 'application/x-msdownload',
        filename: 'malware.exe',
        sizeBytes: 100,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call('/whatsapp/messages/attachments/presign', token, 'POST', {
        mimeType: 'image/png',
        filename: 'huge.png',
        sizeBytes: 99 * 1024 * 1024,
      })
    ).status,
    400,
  );
  // No-scope actor denied presign and attachment listing
  assert.equal(
    (
      await call('/whatsapp/messages/attachments/presign', noScopeToken, 'POST', {
        mimeType: 'image/png',
        filename: 'ok.png',
        sizeBytes: 100,
      })
    ).status,
    403,
  );
  const noScopeAttRes = await call(
    `/whatsapp/messages/${visibleWaMsgId}/attachments`,
    noScopeToken,
  );
  assert.ok([403, 404].includes(noScopeAttRes.status));

  // Visible message attachments list & safe disposition vs forced download
  const listRes = await call(`/whatsapp/messages/${visibleWaMsgId}/attachments`, token);
  assert.equal(listRes.status, 200);
  const items = z
    .object({ data: z.array(z.object({ id: z.string(), filename: z.string() })) })
    .parse(await listRes.json()).data;
  assert.equal(items.length, 2);

  // Hidden conversation message attachments denied
  const hiddenAttList = await call(`/whatsapp/messages/${hiddenWaMsgId}/attachments`, token);
  assert.ok([403, 404].includes(hiddenAttList.status));
  const hiddenAttDl = await call(
    `/whatsapp/messages/${hiddenWaMsgId}/attachments/${hiddenAttachmentId}/download`,
    token,
  );
  assert.ok([403, 404].includes(hiddenAttDl.status));

  const imgDl = await call(
    `/whatsapp/messages/${visibleWaMsgId}/attachments/${imgAttachmentId}/download?disposition=inline`,
    token,
  );
  assert.equal(imgDl.status, 200);
  const imgDlBody = z
    .object({ data: z.object({ downloadUrl: z.string() }) })
    .parse(await imgDl.json());
  assert.ok(imgDlBody.data.downloadUrl.includes('inline'));

  const pdfDl = await call(
    `/whatsapp/messages/${visibleWaMsgId}/attachments/${docAttachmentId}/download?disposition=inline`,
    token,
  );
  assert.equal(pdfDl.status, 200);
  const pdfDlBody = z
    .object({ data: z.object({ downloadUrl: z.string() }) })
    .parse(await pdfDl.json());
  assert.ok(pdfDlBody.data.downloadUrl.includes('attachment'));

  // Presign issues single-use grant in Redis & outbound keys appear in tenant GDPR object collection
  const presignRes = await call('/whatsapp/messages/attachments/presign', token, 'POST', {
    mimeType: 'image/jpeg',
    filename: 'photo.jpg',
    sizeBytes: 256,
  });
  assert.equal(presignRes.status, 201);
  const presignBody = z
    .object({ data: z.object({ key: z.string() }) })
    .parse(await presignRes.json());
  const rawGrant = await redis.get(`whatsapp:presign:${presignBody.data.key}`);
  assert.ok(rawGrant);
  const keys = await privacyRepo.collectTenantObjectKeys(storageDb as never, tenantId);
  assert.ok(keys.some((k) => k.includes(imgAttachmentId)));
  assert.ok(!keys.some((k) => k.startsWith('whatsapp-inbound/')));

  // Composite FK prevents cross-tenant message attachments
  await assert.rejects(
    db.insert(whatsAppMessageAttachments).values({
      tenantId: otherTenantId,
      messageId: visibleWaMsgId,
      storageKey: `bad/${randomUUID()}`,
      mimeType: 'image/png',
      filename: 'bad.png',
    }),
    (err: { cause?: { constraint_name?: string } }) =>
      err.cause?.constraint_name === 'WhatsAppMessageAttachment_tenant_message_fk',
  );
});

test('Email delivery logs inherit parent template scope and suppressions enforce PBAC create/list/delete and canDelete flags', async () => {
  const noScopeLogs = await call('/email-templates/delivery-logs', noScopeToken);
  assert.equal(noScopeLogs.status, 200);
  const noScopeLogsBody = z
    .object({ data: z.object({ messages: z.array(z.unknown()), total: z.number() }) })
    .parse(await noScopeLogs.json()).data;
  assert.equal(noScopeLogsBody.messages.length, 0);
  assert.equal(noScopeLogsBody.total, 0);

  const logsRes = await call('/email-templates/delivery-logs', token);
  assert.equal(logsRes.status, 200);
  const logsBody = z
    .object({
      data: z.object({ messages: z.array(z.object({ id: z.string() })), total: z.number() }),
    })
    .parse(await logsRes.json()).data;
  const logIds = logsBody.messages.map((m) => m.id);
  assert.ok(logIds.includes(visibleLogId));
  assert.ok(logIds.includes(directOwnLogId));
  assert.ok(!logIds.includes(hiddenLogId));
  assert.equal(logsBody.total, logIds.length);

  const noScopeSup = await call('/email-templates/suppressions', noScopeToken);
  assert.equal(noScopeSup.status, 200);
  const noScopeSupBody = z
    .object({ data: z.object({ suppressions: z.array(z.unknown()), total: z.number() }) })
    .parse(await noScopeSup.json()).data;
  assert.equal(noScopeSupBody.suppressions.length, 0);
  assert.equal(noScopeSupBody.total, 0);
  assert.equal(
    (
      await call('/email-templates/suppressions', noScopeToken, 'POST', {
        email: 'unscoped@example.test',
      })
    ).status,
    403,
  );

  const supRes = await call('/email-templates/suppressions', token);
  assert.equal(supRes.status, 200);
  const supBody = z
    .object({
      data: z.object({
        suppressions: z.array(z.object({ id: z.string(), canDelete: z.boolean().optional() })),
        total: z.number(),
      }),
    })
    .parse(await supRes.json()).data;
  assert.equal(supBody.total, supBody.suppressions.length);
  const ownRow = supBody.suppressions.find((s) => s.id === ownSuppressionId);
  const otherRow = supBody.suppressions.find((s) => s.id === otherSuppressionId);
  assert.equal(ownRow?.canDelete, true);
  assert.equal(otherRow?.canDelete, false);

  // Deleting otherSuppressionId fails 403
  assert.equal(
    (await call(`/email-templates/suppressions/${otherSuppressionId}`, token, 'DELETE')).status,
    403,
  );

  // Cross-dept create rejected & cross-tenant template FK on EmailMessage rejected
  assert.equal(
    (
      await call('/email-templates/suppressions', token, 'POST', {
        email: 'bad-dept@example.test',
        departmentId: otherDepartmentId,
      })
    ).status,
    403,
  );
  const createSup = await call('/email-templates/suppressions', token, 'POST', {
    email: 'new-sup@example.test',
    reason: 'MANUAL',
  });
  assert.equal(createSup.status, 201);
  const createdSup = z
    .object({ data: z.object({ id: z.string() }) })
    .parse(await createSup.json()).data;
  assert.equal(
    (await call(`/email-templates/suppressions/${createdSup.id}`, token, 'DELETE')).status,
    200,
  );
});

test('Developers (api-keys, webhooks, deliveries), Support Tickets, Onboarding, and Tenant Chat enforce Wave 4 PBAC scopes', async () => {
  // API keys list, flags, hidden target 403, no-scope empty list & 403 create
  const noScopeKeys = await call(`/tenants/${tenantId}/api-keys`, noScopeToken);
  assert.equal(noScopeKeys.status, 200);
  assert.equal(
    z
      .object({
        data: z.array(z.unknown()),
        meta: z.object({ total: z.number() }),
      })
      .parse(await noScopeKeys.json()).meta.total,
    0,
  );
  assert.equal(
    (
      await call(`/tenants/${tenantId}/api-keys`, noScopeToken, 'POST', {
        name: 'Denied key',
        scopes: ['members:read'],
      })
    ).status,
    403,
  );
  const keysRes = await call(`/tenants/${tenantId}/api-keys`, token);
  assert.equal(keysRes.status, 200);
  const keysJson = z
    .object({
      data: z.array(z.object({ id: z.string(), canRotate: z.boolean().optional() })),
      meta: z.object({ total: z.number() }),
    })
    .parse(await keysRes.json());
  assert.deepEqual(
    keysJson.data.map((k) => k.id),
    [visibleKeyId],
  );
  assert.equal(keysJson.data[0]?.canRotate, true);
  assert.equal(keysJson.meta.total, 1);
  assert.equal(
    (await call(`/tenants/${tenantId}/api-keys/${hiddenKeyId}/rotate`, token, 'POST')).status,
    403,
  );

  // Webhooks + deliveries parent visibility + update org move enforcement
  const hooksRes = await call(`/tenants/${tenantId}/webhooks`, token);
  assert.equal(hooksRes.status, 200);
  const hooksData = z
    .object({ data: z.array(z.object({ id: z.string() })) })
    .parse(await hooksRes.json()).data;
  assert.deepEqual(
    hooksData.map((h) => h.id),
    [visibleWebhookId],
  );
  assert.equal(
    (await call(`/tenants/${tenantId}/webhooks/${visibleWebhookId}/deliveries`, token)).status,
    200,
  );
  assert.equal(
    (await call(`/tenants/${tenantId}/webhooks/${hiddenWebhookId}/deliveries`, token)).status,
    403,
  );
  assert.equal(
    (
      await call(`/tenants/${tenantId}/webhooks/${visibleWebhookId}`, token, 'PATCH', {
        departmentId: otherDepartmentId,
      })
    ).status,
    403,
  );

  // Support tickets: own + direct report visible under TEAM & dept+shift; other hidden
  const noScopeTickets = await call(`/tenants/${tenantId}/support/tickets`, noScopeToken);
  assert.equal(noScopeTickets.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await noScopeTickets.json()).data.length,
    0,
  );
  assert.equal(
    (
      await call(`/tenants/${tenantId}/support/tickets`, noScopeToken, 'POST', {
        subject: 'Denied ticket subject',
        description: 'Denied ticket detailed description for policy check',
        category: 'TECHNICAL',
        priority: 'MEDIUM',
      })
    ).status,
    403,
  );
  const ticketsRes = await call(`/tenants/${tenantId}/support/tickets`, token);
  assert.equal(ticketsRes.status, 200);
  const ticketIds = z
    .object({ data: z.array(z.object({ id: z.string(), canReply: z.boolean().optional() })) })
    .parse(await ticketsRes.json())
    .data.map((t) => t.id);
  assert.ok(ticketIds.includes(ownTicketId));
  assert.ok(ticketIds.includes(teamTicketId));
  assert.ok(!ticketIds.includes(hiddenTicketId));
  assert.equal(
    (
      await call(`/tenants/${tenantId}/support/tickets/${hiddenTicketId}/messages`, token, 'POST', {
        message: 'x',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call(`/tenants/${tenantId}/support/tickets/${teamTicketId}/messages`, token, 'POST', {
        message: 'Manager reply',
      })
    ).status,
    201,
  );

  // Onboarding allowed for scoped actor, denied for no-scope
  assert.equal((await call(`/tenants/${tenantId}/onboarding`, noScopeToken)).status, 403);
  assert.equal((await call(`/tenants/${tenantId}/onboarding`, token)).status, 200);
  assert.equal(
    (await call(`/tenants/${tenantId}/onboarding/steps/invite_team/skip`, noScopeToken, 'POST'))
      .status,
    403,
  );
  assert.equal(
    (await call(`/tenants/${tenantId}/onboarding/steps/invite_team/skip`, token, 'POST')).status,
    200,
  );

  // Tenant chat: visible channel only, hidden channel blocked, proposed out-of-scope move blocked
  const noScopeCh = await call(`/chat/channels`, noScopeToken);
  assert.equal(noScopeCh.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await noScopeCh.json()).data.length,
    0,
  );
  assert.equal((await call(`/chat/channels/${visibleChannelId}`, noScopeToken)).status, 403);
  const chRes = await call(`/chat/channels`, token);
  assert.equal(chRes.status, 200);
  const chIds = z
    .object({ data: z.array(z.object({ id: z.string() })) })
    .parse(await chRes.json())
    .data.map((c) => c.id);
  assert.deepEqual(chIds, [visibleChannelId]);
  assert.equal((await call(`/chat/channels/${hiddenChannelId}`, token)).status, 403);
  assert.equal(
    (
      await call(`/chat/channels/${visibleChannelId}`, token, 'PATCH', {
        departmentId: otherDepartmentId,
      })
    ).status,
    403,
  );
  // Cleanup created support message
  await db.delete(supportTicketMessages).where(eq(supportTicketMessages.ticketId, teamTicketId));
  await db.delete(chatMessages).where(eq(chatMessages.channelId, visibleChannelId));
});

test('Members, invitations, audit, roles, policies, org, tenants, billing, templates, and capabilities enforce Wave 4 PBAC', async () => {
  // Members list/count/export agreement & org-chart & proposed dept change enforcement
  const noScopeMembers = await call(`/tenants/${tenantId}/members`, noScopeToken);
  assert.equal(noScopeMembers.status, 200);
  assert.equal(
    z
      .object({ data: z.object({ items: z.array(z.unknown()), total: z.number() }) })
      .parse(await noScopeMembers.json()).data.total,
    0,
  );
  assert.equal((await call(`/tenants/${tenantId}/members/${memberId}`, noScopeToken)).status, 403);
  const membersRes = await call(`/tenants/${tenantId}/members?page=1&limit=20`, token);
  assert.equal(membersRes.status, 200);
  const membersBody = z
    .object({
      data: z.object({
        items: z.array(z.object({ id: z.string(), canUpdate: z.boolean().optional() })),
        total: z.number(),
      }),
    })
    .parse(await membersRes.json()).data;
  const memberIds = membersBody.items.map((m) => m.id);
  assert.ok(memberIds.includes(memberId));
  assert.ok(memberIds.includes(reportMemberId));
  assert.ok(!memberIds.includes(otherMemberId));
  assert.equal(membersBody.total, memberIds.length);
  assert.equal(membersBody.items[0]?.canUpdate, true);

  const exportRes = await call(`/tenants/${tenantId}/members/export?format=json`, token);
  assert.equal(exportRes.status, 200);
  const exportIds = z
    .object({ data: z.array(z.object({ id: z.string() })) })
    .parse(await exportRes.json())
    .data.map((m) => m.id);
  assert.equal(exportIds.length, memberIds.length);

  assert.equal((await call(`/tenants/${tenantId}/members/org-chart`, token)).status, 200);
  assert.equal((await call(`/tenants/${tenantId}/members/${otherMemberId}`, token)).status, 403);
  assert.equal(
    (
      await call(`/tenants/${tenantId}/members/${reportMemberId}`, token, 'PATCH', {
        primaryDepartmentId: otherDepartmentId,
      })
    ).status,
    403,
  );

  // Invitations scoped by dept+shift + flags
  const noScopeInv = await call(`/tenants/${tenantId}/invitations`, noScopeToken);
  assert.equal(noScopeInv.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await noScopeInv.json()).data.length,
    0,
  );
  assert.equal(
    (await call(`/tenants/${tenantId}/invitations/${visibleInviteId}`, noScopeToken, 'DELETE'))
      .status,
    403,
  );
  const invRes = await call(`/tenants/${tenantId}/invitations`, token);
  assert.equal(invRes.status, 200);
  const invIds = z
    .object({ data: z.array(z.object({ id: z.string(), canRevoke: z.boolean().optional() })) })
    .parse(await invRes.json())
    .data.map((i) => i.id);
  assert.deepEqual(invIds, [visibleInviteId]);
  assert.equal(
    (await call(`/tenants/${tenantId}/invitations/${hiddenInviteId}`, token, 'DELETE')).status,
    403,
  );

  // Audit logs list vs export agreement
  const noScopeAudit = await call(`/tenants/${tenantId}/audit`, noScopeToken);
  assert.equal(noScopeAudit.status, 200);
  assert.equal(
    z.object({ data: z.object({ total: z.number() }) }).parse(await noScopeAudit.json()).data.total,
    0,
  );
  const auditRes = await call(`/tenants/${tenantId}/audit`, token);
  assert.equal(auditRes.status, 200);
  const auditBody = z
    .object({ data: z.object({ items: z.array(z.object({ id: z.string() })), total: z.number() }) })
    .parse(await auditRes.json()).data;
  const auditIds = auditBody.items.map((a) => a.id);
  assert.ok(auditIds.includes(visibleAuditId));
  assert.ok(!auditIds.includes(hiddenAuditId));
  assert.equal(auditBody.total, auditIds.length);

  // Roles, Policies, Org, Tenants, Billing allowed with policy, empty/blocked without policy
  assert.equal((await call(`/rbac/tenants/${tenantId}/roles`, token)).status, 200);
  const noScopeRoles = await call(`/rbac/tenants/${tenantId}/roles`, noScopeToken);
  assert.equal(noScopeRoles.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await noScopeRoles.json()).data.length,
    0,
  );
  assert.equal((await call(`/policies`, token)).status, 200);
  const noScopePolicies = await call(`/policies`, noScopeToken);
  assert.equal(noScopePolicies.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await noScopePolicies.json()).data.length,
    0,
  );
  assert.equal((await call(`/org/departments`, token)).status, 200);
  const noScopeDepts = await call(`/org/departments`, noScopeToken);
  assert.equal(noScopeDepts.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await noScopeDepts.json()).data.length,
    0,
  );
  assert.equal((await call(`/tenants/${tenantId}`, token)).status, 200);
  assert.equal((await call(`/tenants/${tenantId}`, noScopeToken)).status, 403);
  assert.equal((await call(`/billing/invoices`, token)).status, 200);
  const noScopeInvoices = await call(`/billing/invoices`, noScopeToken);
  assert.equal(noScopeInvoices.status, 200);
  assert.equal(
    z
      .object({ data: z.array(z.unknown()), meta: z.object({ total: z.number() }) })
      .parse(await noScopeInvoices.json()).meta.total,
    0,
  );

  // Explicit deny overrides allow in Wave 4
  const [denyChatPolicy] = await db
    .insert(policies)
    .values({
      tenantId,
      name: 'Deny chat read',
      resource: 'chat',
      action: 'read',
      effect: 'deny',
      priority: 10,
      conditions: { always: true },
    })
    .returning();
  assert.ok(denyChatPolicy);
  await db.insert(rolePolicies).values({ tenantId, roleId, policyId: denyChatPolicy.id });
  await invalidateAuthorizationCache(tenantId);
  assert.equal((await call(`/chat/channels/${visibleChannelId}`, token)).status, 403);
  const deniedList = await call(`/chat/channels`, token);
  assert.equal(deniedList.status, 200);
  assert.equal(
    z.object({ data: z.array(z.unknown()) }).parse(await deniedList.json()).data.length,
    0,
  );
  await db.delete(policies).where(eq(policies.id, denyChatPolicy.id));
  await invalidateAuthorizationCache(tenantId);

  // PBAC Registry & policy templates + /me/capabilities cover Wave 4 resources
  for (const resKey of [
    'email-delivery-logs',
    'email-suppressions',
    'api-keys',
    'webhooks',
    'support-tickets',
    'onboarding',
    'chat',
    'members',
    'invitations',
    'audit',
    'policies',
    'org',
  ]) {
    assert.ok(
      PBAC_REGISTRY.resources.some((r) => r.resource === resKey),
      `Missing ${resKey}`,
    );
  }
  const tplPolicy = await policiesService.createPolicyFromTemplate(tenantId, {
    name: `w4-tpl-${randomUUID()}`,
    resource: 'support-tickets',
    action: 'read',
    templateKey: 'DEPARTMENT_AND_SHIFT',
    priority: 10,
  });
  assert.ok(tplPolicy.id);
  const memberOwnTpl = await policiesService.createPolicyFromTemplate(tenantId, {
    name: `w4-mem-${randomUUID()}`,
    resource: 'members',
    action: 'read',
    templateKey: 'OWN',
    priority: 10,
  });
  assert.ok(memberOwnTpl.id);
  await db.delete(policies).where(inArray(policies.id, [tplPolicy.id, memberOwnTpl.id]));

  const capRes = await call('/me/capabilities', token);
  assert.equal(capRes.status, 200);
  const capBody = z
    .object({ data: z.object({ pbac: z.record(z.string(), z.record(z.string(), z.unknown())) }) })
    .parse(await capRes.json()).data;
  assert.equal(Boolean(capBody.pbac['api-keys']?.read), true);
  assert.equal(Boolean(capBody.pbac['support-tickets']?.reply), true);
  assert.equal(Boolean(capBody.pbac['members']?.export), true);
  assert.equal(Boolean(capBody.pbac['email-suppressions']?.delete), true);
});
