import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients, redis } from '@/config/redis';
import { files, fileShares, leads, tenantMembers, tenants, users } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { passwordHasher } from '@/lib/password-hasher';
import { escapeLike } from '@/lib/utils';
import { sendMessageDto } from '@/modules/chat/chat.dto';
import * as chatService from '@/modules/chat/chat.service';
import type { ChatContext } from '@/modules/chat/chat.types';
import { sanitizeHtmlContent } from '@/modules/email-templates/email-templates.service';
import * as filesService from '@/modules/files/files.service';
import { leadsRepo } from '@/modules/leads/leads.repository';
import * as searchRepo from '@/modules/search/search.repository';
import * as whatsappOtpService from '@/modules/whatsapp/services/whatsapp-otp.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];
const redisCleanupKeys: string[] = [];

after(async () => {
  for (const key of redisCleanupKeys) {
    await redis.del(key).catch(() => {});
  }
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

test('G2: sanitizeHtmlContent strips OWASP XSS vectors including svg/onerror/data/mixed-case javascript', () => {
  const vectors = [
    '<svg onload="alert(1)"><circle r="10"/></svg>',
    '<img src="https://cdn.example.com/a.png" onerror="alert(1)" />',
    '<a href="JaVaScRiPt:alert(1)">Click</a>',
    '<a href="data:text/html,<script>alert(1)</script>">DataLink</a>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<scr<script>ipt>alert(1)</scr</script>ipt>',
    '<form action="https://evil.test"><input value="x"/></form>',
  ];

  for (const payload of vectors) {
    const cleaned = sanitizeHtmlContent(payload);
    assert.doesNotMatch(cleaned, /onerror|onload|<svg|<iframe|<script|<form/i);
    assert.doesNotMatch(cleaned, /javascript:|data:text\/html/i);
  }
});

test('G3: escapeLike prevents wildcard injection in live Postgres search and leads queries', async () => {
  assert.equal(escapeLike('100%_test\\dir'), '100\\%\\_test\\\\dir');

  const tenantId = randomUUID();
  const userLiteralId = randomUUID();
  const userOtherId = randomUUID();
  createdTenantIds.push(tenantId);
  createdUserIds.push(userLiteralId, userOtherId);

  await db.insert(tenants).values({
    id: tenantId,
    name: `Like Test ${tenantId.slice(0, 6)}`,
    slug: `like-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
    databaseMode: 'shared',
  });
  await db.insert(users).values([
    {
      id: userLiteralId,
      email: `100%_literal_${userLiteralId}@example.com`,
      firstName: '100%Literal',
      lastName: 'User_A',
      status: 'ACTIVE',
    },
    {
      id: userOtherId,
      email: `plain_${userOtherId}@example.com`,
      firstName: 'PlainUser',
      lastName: 'OtherB',
      status: 'ACTIVE',
    },
  ]);

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(tenantMembers).values([
      { tenantId, userId: userLiteralId, status: 'ACTIVE' },
      { tenantId, userId: userOtherId, status: 'ACTIVE' },
    ]);
    await tx.insert(leads).values([
      { tenantId, name: 'Deal 50%_Off', email: 'a@test.local', status: 'new' },
      { tenantId, name: 'Deal Regular', email: 'b@test.local', status: 'new' },
    ]);
  });

  await withTenantTransaction(tenantId, async () => {
    const memberHits = await searchRepo.searchMembers(tenantId, '100%');
    assert.equal(memberHits.length, 1);
    assert.match(memberHits[0]!.title, /100%Literal/);

    const leadHits = await leadsRepo.listLeads(tenantId, { search: '50%_', page: 1, limit: 20 });
    assert.equal(leadHits.total, 1);
    assert.equal(leadHits.items[0]!.name, 'Deal 50%_Off');
  });
});

test('R4: public share enforces atomic maxDownloads under concurrency and locks token after 5 wrong passwords', async () => {
  const tenantId = randomUUID();
  const userId = randomUUID();
  const fileId = randomUUID();
  createdTenantIds.push(tenantId);
  createdUserIds.push(userId);

  await db.insert(tenants).values({
    id: tenantId,
    name: `Share Test ${tenantId.slice(0, 6)}`,
    slug: `share-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
    databaseMode: 'shared',
  });
  await db.insert(users).values({
    id: userId,
    email: `share-owner-${userId}@example.com`,
    firstName: 'Share',
    lastName: 'Owner',
    status: 'ACTIVE',
  });

  const maxOneToken = `tok_${randomUUID()}`;
  const lockedToken = `tok_${randomUUID()}`;
  const lockedHash = createHash('sha256').update(lockedToken).digest('hex');
  redisCleanupKeys.push(`share:lock:${lockedHash}`, `share:fail:${lockedHash}`);

  const pwHash = await passwordHasher.hash('CorrectHorse#99');

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(files).values({
      id: fileId,
      tenantId,
      ownerId: userId,
      filename: 'secret-report.pdf',
      key: `tenants/${tenantId}/files/${fileId}/secret-report.pdf`,
      contentType: 'application/pdf',
      size: 2048,
      status: 'UPLOADED',
      scanStatus: 'CLEAN',
      isDeleted: false,
    });

    await tx.insert(fileShares).values([
      {
        tenantId,
        fileId,
        createdBy: userId,
        tokenHash: createHash('sha256').update(maxOneToken).digest('hex'),
        maxDownloads: 1,
        downloadCount: 0,
      },
      {
        tenantId,
        fileId,
        createdBy: userId,
        tokenHash: lockedHash,
        passwordHash: pwHash,
        maxDownloads: 10,
        downloadCount: 0,
      },
    ]);
  });

  // Concurrent requests against maxDownloads: 1 must only allow 1 slot
  const [resA, resB] = await Promise.allSettled([
    filesService.accessShare(maxOneToken),
    filesService.accessShare(maxOneToken),
  ]);
  const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
  const rejected = [resA, resB].filter((r) => r.status === 'rejected');
  assert.equal(
    fulfilled.length,
    1,
    `Expected 1 fulfilled share access, got rejections: ${rejected.map((r) => String(r.reason)).join('; ')}`,
  );
  assert.equal(rejected.length, 1);

  // 5 failed passwords lock out even the valid password
  for (let i = 0; i < 5; i++) {
    await assert.rejects(
      () => filesService.accessShare(lockedToken, 'WrongPass'),
      /Invalid share credentials|not found or expired/i,
    );
  }
  await assert.rejects(
    () => filesService.accessShare(lockedToken, 'CorrectHorse#99'),
    /not found or expired/i,
  );
});

test('R11: chat attachments validate MIME/size, bind to presign grant, reject unattached downloads and force safe disposition', async () => {
  assert.equal(
    sendMessageDto.safeParse({
      body: 'hi',
      attachments: [
        {
          id: randomUUID(),
          key: 'chat/t/c/f/evil.html',
          filename: 'evil.html',
          mimeType: 'text/html',
          sizeBytes: 120,
        },
      ],
    }).success,
    false,
  );

  const tenantId = randomUUID();
  const userId = randomUUID();
  createdTenantIds.push(tenantId);
  createdUserIds.push(userId);

  await db.insert(tenants).values({
    id: tenantId,
    name: `Chat Sec ${tenantId.slice(0, 6)}`,
    slug: `chatsec-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
    databaseMode: 'shared',
  });
  await db.insert(users).values({
    id: userId,
    email: `chat-sec-${userId}@example.com`,
    firstName: 'Chat',
    lastName: 'Tester',
    status: 'ACTIVE',
  });

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.insert(tenantMembers).values({
      tenantId,
      userId,
      status: 'ACTIVE',
    });
  });

  const ctx: ChatContext = { scope: 'tenant', tenantId, actorId: userId, canManage: true };

  await withTenantTransaction(tenantId, async () => {
    const channel = await chatService.createChannel(ctx, {
      name: 'general-sec',
      type: 'PUBLIC',
      memberIds: [],
    });
    const channelId = channel.id;
    // Reject forged/un-presigned attachment key on sendMessage
    await assert.rejects(
      () =>
        chatService.sendMessage(ctx, channelId, {
          body: 'Forged attachment',
          mentions: [],
          attachments: [
            {
              id: randomUUID(),
              key: `chat/${tenantId}/${channelId}/${randomUUID()}/fake.pdf`,
              filename: 'fake.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 100,
            },
          ],
        }),
      /upload grant/i,
    );

    // Unattached key cannot generate download URL
    await assert.rejects(
      () =>
        chatService.getAttachmentDownloadUrl(ctx, {
          channelId,
          key: `chat/${tenantId}/${channelId}/never-attached/doc.pdf`,
          disposition: 'inline',
        }),
      /no longer available/i,
    );

    // Valid presign + send + forced attachment disposition for PDF
    const presigned = await chatService.presignAttachmentUpload(ctx, {
      channelId,
      filename: 'spec.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    });
    redisCleanupKeys.push(`chat:presign:${presigned.key}`);

    await chatService.sendMessage(ctx, channelId, {
      body: 'Valid PDF',
      mentions: [],
      attachments: [
        {
          id: presigned.id,
          key: presigned.key,
          filename: 'spec.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
        },
      ],
    });

    const dl = await chatService.getAttachmentDownloadUrl(ctx, {
      channelId,
      key: presigned.key,
      disposition: 'inline',
    });
    assert.match(dl.downloadUrl, /response-content-disposition=attachment/i);
  });
});

test('R14: WhatsApp OTP enforces per-IP rate limiting with atomic counters', async () => {
  const origFlag = env.ENABLE_WHATSAPP_AUTH_OTP;
  const fakeIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
  redisCleanupKeys.push(`wa:otp:ip:${fakeIp}`);
  (env as { ENABLE_WHATSAPP_AUTH_OTP: boolean }).ENABLE_WHATSAPP_AUTH_OTP = true;

  try {
    // Exhaust the 20/hr IP limit cleanly via Redis counter to avoid hitting WhatsApp transport 20 times
    await redis.set(`wa:otp:ip:${fakeIp}`, '20', 'EX', 3600);
    await assert.rejects(
      () => whatsappOtpService.sendOtp({ phoneNumber: '+919876543210', purpose: 'LOGIN' }, fakeIp),
      /Too many OTP requests from this network address/i,
    );
  } finally {
    (env as { ENABLE_WHATSAPP_AUTH_OTP: boolean }).ENABLE_WHATSAPP_AUTH_OTP = origFlag;
  }
});
