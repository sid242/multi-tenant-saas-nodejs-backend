import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';

import type { BounceWebhookDto } from '@/modules/email-templates/email-templates.dto';
import {
  snsCertificateUrl,
  snsSigningString,
  verifySnsMessage,
} from '@/modules/email-templates/sns-verifier';

const topic = 'arn:aws:sns:us-east-1:123456789012:bounces';
const certUrl = 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-test.pem';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const load = async () => pem;

function notification(version = '2'): BounceWebhookDto {
  const payload = {
    Type: 'Notification',
    Message: '{"notificationType":"Bounce"}',
    MessageId: 'message-123',
    TopicArn: topic,
    Timestamp: new Date().toISOString(),
    SignatureVersion: version,
    SigningCertURL: certUrl,
  };
  return {
    ...payload,
    Signature: sign(
      version === '2' ? 'RSA-SHA256' : 'RSA-SHA1',
      Buffer.from(snsSigningString(payload)),
      privateKey,
    ).toString('base64'),
  };
}

test('SNS canonical signing string follows AWS field order and preserves original text', () => {
  assert.equal(
    snsSigningString({
      Type: 'Notification',
      Message: 'hello\nworld',
      MessageId: 'id',
      Subject: '',
      Timestamp: 'time',
      TopicArn: topic,
    }),
    `Message\nhello\nworld\nMessageId\nid\nSubject\n\nTimestamp\ntime\nTopicArn\n${topic}\nType\nNotification\n`,
  );
  assert.equal(
    snsSigningString({
      Type: 'SubscriptionConfirmation',
      Message: 'confirm',
      MessageId: 'id',
      SubscribeURL: 'https://example.com',
      Timestamp: 'time',
      Token: 'token',
      TopicArn: topic,
    }),
    `Message\nconfirm\nMessageId\nid\nSubscribeURL\nhttps://example.com\nTimestamp\ntime\nToken\ntoken\nTopicArn\n${topic}\nType\nSubscriptionConfirmation\n`,
  );
});

test('SNS verifies both RSA signature versions and returns a topic-scoped replay key', async () => {
  for (const version of ['1', '2']) {
    assert.match(
      await verifySnsMessage(notification(version), topic, load),
      /^email:sns:replay:[a-f0-9]{64}$/,
    );
  }
});

test('SNS rejects forged, tampered, unsigned, stale, future and wrong-topic messages', async () => {
  const original = notification();
  for (const patch of [
    { Message: 'tampered' },
    { Signature: 'Zm9yZ2Vk' },
    { SignatureVersion: '3' },
    { Timestamp: new Date(Date.now() - 901_000).toISOString() },
    { Timestamp: new Date(Date.now() + 120_000).toISOString() },
    { Timestamp: 'invalid' },
    { TopicArn: topic + '-other' },
    { Signature: undefined },
    { MessageId: undefined },
    { Type: 'UnsubscribeConfirmation' },
  ])
    await assert.rejects(verifySnsMessage({ ...original, ...patch }, topic, load));
  await assert.rejects(verifySnsMessage(original, undefined, load));
  await assert.rejects(verifySnsMessage({ Type: 'Notification', TopicArn: topic }, topic, load));
});

test('SNS certificate URLs cannot redirect to arbitrary hosts, paths or credentials', () => {
  assert.equal(snsCertificateUrl(certUrl, topic).href, certUrl);
  for (const url of [
    'http://sns.us-east-1.amazonaws.com/SimpleNotificationService-test.pem',
    certUrl + '?redirect=https://127.0.0.1',
    certUrl + '#fragment',
    certUrl.replace('sns.us-east-1.amazonaws.com', 'sns.us-east-1.amazonaws.com.evil.example'),
    certUrl.replace('us-east-1', 'us-west-2'),
    certUrl.replace('https://', 'https://user@'),
    'https://127.0.0.1/SimpleNotificationService-test.pem',
    'https://sns.us-east-1.amazonaws.com/other.pem',
    'https://sns.us-east-1.amazonaws.com:444/SimpleNotificationService-test.pem',
  ])
    assert.throws(() => snsCertificateUrl(url, topic));
});
