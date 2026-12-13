import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import http from 'node:http';
import { after, test } from 'node:test';
import type { Job } from 'bullmq';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { tenants, webhookDeliveries, webhookEndpoints } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { decrypt, encrypt } from '@/lib/crypto';
import * as developersService from '@/modules/developers/developers.service';
import { closeQueues, webhookQueue } from '@/queues';
import {
  processWebhookDelivery,
  type WebhookDeliveryJobData,
} from '@/queues/workers/webhook.worker';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
});

async function startLocalReceiver(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      handler(req, Buffer.concat(chunks).toString('utf8'), res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    url: `http://127.0.0.1:${address.port}/webhook`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

function makeFakeJob(data: WebhookDeliveryJobData): Job<WebhookDeliveryJobData> {
  return { data } as unknown as Job<WebhookDeliveryJobData>;
}

test('REM-05 developer webhook delivery: HMAC signature, 5xx retry, FAILING threshold, redirects, SSRF, and cross-tenant isolation', async (t) => {
  const run = randomUUID();
  const [tenantA, tenantB] = await db
    .insert(tenants)
    .values([
      { name: 'Webhook Tenant A', slug: `wh-a-${run}`, status: 'ACTIVE' },
      { name: 'Webhook Tenant B', slug: `wh-b-${run}`, status: 'ACTIVE' },
    ])
    .returning();
  assert.ok(tenantA && tenantB);

  const rawSecret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
  const secretEncrypted = encrypt(rawSecret);

  const received: Array<{
    headers: http.IncomingHttpHeaders;
    body: string;
    attemptIndex: number;
  }> = [];
  let mode: 'ok' | 'fail-once' | 'redirect' | 'always-500' = 'ok';
  let callCount = 0;

  const receiver = await startLocalReceiver((req, body, res) => {
    callCount += 1;
    received.push({ headers: req.headers, body, attemptIndex: callCount });
    if (mode === 'redirect') {
      res.writeHead(302, { Location: 'http://127.0.0.1/other' });
      res.end();
      return;
    }
    if (mode === 'fail-once' && callCount === 1) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Service Unavailable');
      return;
    }
    if (mode === 'always-500') {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Error');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  try {
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        tenantId: tenantA.id,
        url: receiver.url,
        description: 'REM-05 local receiver',
        events: ['task.created'],
        secretEncrypted,
        status: 'ACTIVE',
      })
      .returning();
    assert.ok(endpoint);

    await t.test('delivers valid HMAC-SHA256 signed payload and records SUCCESS', async () => {
      mode = 'ok';
      const [delivery] = await db
        .insert(webhookDeliveries)
        .values({
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          eventId: `evt_${randomUUID()}`,
          eventType: 'task.created',
          payload: { taskId: 't-1' },
          status: 'PENDING',
          attempt: 1,
        })
        .returning();
      assert.ok(delivery);

      await processWebhookDelivery(
        makeFakeJob({
          deliveryId: delivery.id,
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          url: receiver.url,
          secretEncrypted,
          eventId: delivery.eventId,
          eventType: delivery.eventType,
          payload: delivery.payload,
          attempt: 1,
        }),
      );

      const last = received.at(-1);
      assert.ok(last);
      const ts = String(last.headers['x-webhook-timestamp']);
      const sigHeader = String(last.headers['x-webhook-signature']);
      const expectedSig = crypto
        .createHmac('sha256', decrypt(secretEncrypted))
        .update(`${ts}.${last.body}`)
        .digest('hex');
      assert.equal(sigHeader, `sha256=${expectedSig}`);

      const [updated] = await db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, delivery.id));
      assert.equal(updated?.status, 'SUCCESS');
      assert.equal(updated?.responseStatus, 200);
    });

    await t.test('5xx triggers retry error then succeeds on subsequent attempt', async () => {
      mode = 'fail-once';
      callCount = 0;
      const [delivery] = await db
        .insert(webhookDeliveries)
        .values({
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          eventId: `evt_${randomUUID()}`,
          eventType: 'task.created',
          payload: { retry: true },
          status: 'PENDING',
          attempt: 1,
        })
        .returning();
      assert.ok(delivery);

      await assert.rejects(
        () =>
          processWebhookDelivery(
            makeFakeJob({
              deliveryId: delivery.id,
              endpointId: endpoint.id,
              tenantId: tenantA.id,
              url: receiver.url,
              secretEncrypted,
              eventId: delivery.eventId,
              eventType: delivery.eventType,
              payload: delivery.payload,
              attempt: 1,
            }),
          ),
        /HTTP 503/,
      );

      const [afterFail] = await db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, delivery.id));
      assert.equal(afterFail?.status, 'FAILED');
      assert.equal(afterFail?.responseStatus, 503);

      await processWebhookDelivery(
        makeFakeJob({
          deliveryId: delivery.id,
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          url: receiver.url,
          secretEncrypted,
          eventId: delivery.eventId,
          eventType: delivery.eventType,
          payload: delivery.payload,
          attempt: 2,
        }),
      );

      const [afterRetry] = await db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, delivery.id));
      assert.equal(afterRetry?.status, 'SUCCESS');
      assert.equal(afterRetry?.attempt, 2);
    });

    await t.test('blocks HTTP redirects and marks delivery FAILED', async () => {
      mode = 'redirect';
      const [delivery] = await db
        .insert(webhookDeliveries)
        .values({
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          eventId: `evt_${randomUUID()}`,
          eventType: 'task.created',
          payload: { redirect: true },
          status: 'PENDING',
          attempt: 1,
        })
        .returning();
      assert.ok(delivery);

      await assert.rejects(
        () =>
          processWebhookDelivery(
            makeFakeJob({
              deliveryId: delivery.id,
              endpointId: endpoint.id,
              tenantId: tenantA.id,
              url: receiver.url,
              secretEncrypted,
              eventId: delivery.eventId,
              eventType: delivery.eventType,
              payload: delivery.payload,
              attempt: 1,
            }),
          ),
        /Webhook redirects are not allowed/,
      );

      const [updated] = await db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, delivery.id));
      assert.equal(updated?.status, 'FAILED');
      assert.equal(updated?.responseStatus, 302);
    });

    await t.test('blocks metadata SSRF URL without making outbound request', async () => {
      const beforeCount = received.length;
      const [delivery] = await db
        .insert(webhookDeliveries)
        .values({
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          eventId: `evt_${randomUUID()}`,
          eventType: 'task.created',
          payload: { ssrf: true },
          status: 'PENDING',
          attempt: 1,
        })
        .returning();
      assert.ok(delivery);

      await processWebhookDelivery(
        makeFakeJob({
          deliveryId: delivery.id,
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          url: 'http://169.254.169.254/latest/meta-data',
          secretEncrypted,
          eventId: delivery.eventId,
          eventType: delivery.eventType,
          payload: delivery.payload,
          attempt: 1,
        }),
      );

      assert.equal(received.length, beforeCount);
      const [updated] = await db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, delivery.id));
      assert.equal(updated?.status, 'FAILED');
      assert.match(updated?.responseBodySnippet ?? '', /SSRF Check Blocked/);
    });

    await t.test(
      'manual redelivery enqueues job and cross-tenant delivery access is denied',
      async (subtest) => {
        const addSpy = subtest.mock.method(
          webhookQueue,
          'add',
          async () => ({ id: 'job-1' }) as never,
        );
        const [delivery] = await db
          .insert(webhookDeliveries)
          .values({
            endpointId: endpoint.id,
            tenantId: tenantA.id,
            eventId: `evt_${randomUUID()}`,
            eventType: 'task.created',
            payload: { manual: true },
            status: 'FAILED',
            attempt: 1,
          })
          .returning();
        assert.ok(delivery);

        const redelivery = await withTenantTransaction(tenantA.id, () =>
          developersService.redeliverWebhook(tenantA.id, endpoint.id, delivery.id),
        );
        assert.equal(redelivery.success, true);
        assert.equal(addSpy.mock.callCount(), 1);

        await assert.rejects(
          () =>
            withTenantTransaction(tenantB.id, () =>
              developersService.listWebhookDeliveries(tenantB.id, endpoint.id, {
                status: 'all',
                page: 1,
                limit: 10,
              }),
            ),
          /not found/i,
        );
      },
    );

    await t.test('attempt >= 5 failure marks webhook endpoint FAILING', async () => {
      mode = 'always-500';
      const [delivery] = await db
        .insert(webhookDeliveries)
        .values({
          endpointId: endpoint.id,
          tenantId: tenantA.id,
          eventId: `evt_${randomUUID()}`,
          eventType: 'task.created',
          payload: { final: true },
          status: 'PENDING',
          attempt: 5,
        })
        .returning();
      assert.ok(delivery);

      await assert.rejects(
        () =>
          processWebhookDelivery(
            makeFakeJob({
              deliveryId: delivery.id,
              endpointId: endpoint.id,
              tenantId: tenantA.id,
              url: receiver.url,
              secretEncrypted,
              eventId: delivery.eventId,
              eventType: delivery.eventType,
              payload: delivery.payload,
              attempt: 5,
            }),
          ),
        /HTTP 500/,
      );

      const [epAfter] = await db
        .select()
        .from(webhookEndpoints)
        .where(eq(webhookEndpoints.id, endpoint.id));
      assert.equal(epAfter?.status, 'FAILING');
    });
  } finally {
    await receiver.close();
  }
});
