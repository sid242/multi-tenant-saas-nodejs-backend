import { Queue, type DefaultJobOptions } from 'bullmq';

import { env } from '@/config/env';
import { createRedis } from '@/config/redis';

export const QUEUES = {
  EMAIL: 'email',
  FILE: 'file-processing',
  MAINTENANCE: 'maintenance',
  DB_OPS: 'db-ops',
  NOTIFICATION: 'notification',
  WEBHOOK: 'webhook-delivery',
  MEMBER_IMPORT: 'member-import',
  WHATSAPP_SEND: 'whatsapp-send',
  WHATSAPP_WEBHOOK: 'whatsapp-webhook',
  WHATSAPP_SCHEDULED: 'whatsapp-scheduled',
  WHATSAPP_TEMPLATE_SYNC: 'whatsapp-template-sync',
} as const;

// Producer connection (used by the API and the worker when it enqueues follow-up jobs).
export const queueConnection = createRedis('queue-producer', {
  forBull: true,
  url: env.QUEUE_REDIS_URL,
});

// Sensible defaults: retry with exponential backoff, and don't let Redis fill up with old jobs.
const defaultJobOptions: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: { age: 3600, count: 1000 },
  // Bound both age and count: keep failed jobs 48h max to limit PII retention in Redis.
  removeOnFail: { age: 48 * 3600, count: 1000 },
};

const make = (name: string): Queue =>
  new Queue(name, { connection: queueConnection, defaultJobOptions });

export const emailQueue = make(QUEUES.EMAIL);
export const fileQueue = make(QUEUES.FILE);
export const maintenanceQueue = make(QUEUES.MAINTENANCE);
export const dbOpsQueue = make(QUEUES.DB_OPS);
export const notificationQueue = make(QUEUES.NOTIFICATION);
export const webhookQueue = make(QUEUES.WEBHOOK);
export const memberImportQueue = make(QUEUES.MEMBER_IMPORT);
export const whatsAppSendQueue = make(QUEUES.WHATSAPP_SEND);
export const whatsAppWebhookQueue = make(QUEUES.WHATSAPP_WEBHOOK);
export const whatsAppScheduledQueue = make(QUEUES.WHATSAPP_SCHEDULED);
export const whatsAppTemplateSyncQueue = make(QUEUES.WHATSAPP_TEMPLATE_SYNC);
export const allQueues: Queue[] = [
  memberImportQueue,
  emailQueue,
  fileQueue,
  maintenanceQueue,
  dbOpsQueue,
  notificationQueue,
  webhookQueue,
  whatsAppSendQueue,
  whatsAppWebhookQueue,
  whatsAppScheduledQueue,
  whatsAppTemplateSyncQueue,
];

/** Closes queues. */
export async function closeQueues(): Promise<void> {
  await Promise.allSettled(allQueues.map((q) => q.close()));
  try {
    queueConnection.disconnect();
  } catch {
    /* ignore disconnect error */
  }
}
