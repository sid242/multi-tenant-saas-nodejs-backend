import type { Job } from 'bullmq';
import { and, eq } from 'drizzle-orm';

import { db } from '@/config/db';
import { logger } from '@/config/logger';
import { tenantMembers, users } from '@/db/schema/index';
import { sendEmail } from '@/lib/mailer';
import { getCatalogEntry } from '@/modules/notifications/notifications.catalog';
import * as repo from '@/modules/notifications/notifications.repository';
import { isWithinQuietHours } from '@/modules/notifications/notifications.service';
import { getPushProvider } from '@/modules/notifications/push/push.registry';
import type {
  PushActor,
  PushDevice,
  PushMessage,
  PushProvider,
} from '@/modules/notifications/push/push.types';
import {
  isWebPushConfigured,
  warnIfWebPushUnconfigured,
} from '@/modules/notifications/push/webpush.provider';

export interface SendEmailJobData {
  deliveryId?: string;
  notificationId?: string;
  userId?: string;
  email?: string;
  title: string;
  body: string;
  link?: string | null;
  tenantId?: string | null;
  type?: string;
}

export interface SendPushJobData {
  deviceOutcomes?: Record<string, 'sent' | 'gone' | 'failed'>;
  deliveryId?: string;
  notificationId: string;
  actorType?: 'USER' | 'STAFF';
  actorId?: string;
  userId?: string;
  title: string;
  body: string;
  link?: string | null;
  tenantId?: string | null;
  category?: string;
  tag?: string;
}

export interface SendPushDeps {
  isConfigured: () => boolean;
  getDevices: (actor: PushActor) => Promise<PushDevice[]>;
  getProvider: (channel: PushDevice['channel']) => PushProvider | undefined;
  deleteDevice: (id: string) => Promise<boolean>;
  markSent: (id: string) => Promise<void>;
  markFailed: (id: string) => Promise<void>;
}

const MAX_DELIVERY_ATTEMPTS = 5;

const defaultSendPushDeps: SendPushDeps = {
  isConfigured: isWebPushConfigured,
  getDevices: repo.getEnabledPushDevicesForActor,
  getProvider: getPushProvider,
  deleteDevice: repo.deletePushDeviceRowById,
  markSent: repo.markPushDeviceSent,
  markFailed: (id) => repo.markPushDeviceFailed(id, 5),
};

async function isRecipientActiveForDelivery(
  userId: string,
  tenantId?: string | null,
): Promise<boolean> {
  const [user] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || user.status !== 'ACTIVE') return false;

  if (tenantId) {
    const [member] = await db
      .select({ status: tenantMembers.status })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
      .limit(1);
    if (!member || member.status !== 'ACTIVE') return false;
  }

  return true;
}

/**
 * Handles send push job.
 */
export async function handleSendPushJob(
  data: SendPushJobData,
  deps: SendPushDeps = defaultSendPushDeps,
  saveOutcomes?: (outcomes: NonNullable<SendPushJobData['deviceOutcomes']>) => Promise<void>,
): Promise<{ sent: number; gone: number; failed: number; retry: number }> {
  const actorId = data.actorId ?? data.userId;
  const actorType = data.actorType ?? 'USER';
  if (!actorId) {
    return { sent: 0, gone: 0, failed: 0, retry: 0 };
  }

  if (!deps.isConfigured()) {
    warnIfWebPushUnconfigured();
    return { sent: 0, gone: 0, failed: 0, retry: 0 };
  }

  const devices = await deps.getDevices({ actorType, actorId });
  const outcomes = { ...data.deviceOutcomes };
  if (devices.length === 0 && Object.keys(outcomes).length === 0) {
    logger.debug(
      { actorType, actorId },
      'No enabled push devices for actor, skipping push delivery',
    );
    return { sent: 0, gone: 0, failed: 0, retry: 0 };
  }

  const msg: PushMessage = {
    notificationId: data.notificationId,
    title: data.title,
    body: data.body,
    link: data.link ?? null,
    tenantId: data.tenantId ?? null,
    category: data.category,
    tag: data.tag ?? data.notificationId,
  };

  const previous = Object.values(outcomes);
  let sent = previous.filter((status) => status === 'sent').length;
  let gone = previous.filter((status) => status === 'gone').length;
  let failed = previous.filter((status) => status === 'failed').length;
  let retry = 0;
  let retryReason = 'Temporary push provider error';

  for (const device of devices) {
    if (outcomes[device.id]) continue;
    const provider = deps.getProvider(device.channel);
    if (!provider || !provider.isConfigured()) continue;

    const result = await provider.send(device, msg);
    if (result.status !== 'retry') {
      outcomes[device.id] = result.status;
      await saveOutcomes?.(outcomes);
    }
    switch (result.status) {
      case 'sent': {
        sent++;
        await deps.markSent(device.id);
        break;
      }
      case 'gone': {
        gone++;
        await deps.deleteDevice(device.id);
        logger.info(
          { actorType, actorId, deviceId: device.id, statusCode: result.statusCode },
          'Removed expired/gone push subscription',
        );
        break;
      }
      case 'failed': {
        failed++;
        await deps.markFailed(device.id);
        logger.warn(
          { actorType, actorId, deviceId: device.id, reason: result.reason },
          'Permanent push delivery failure recorded for device',
        );
        break;
      }
      case 'retry': {
        retry++;
        if (result.reason) retryReason = result.reason;
        logger.warn(
          {
            actorType,
            actorId,
            deviceId: device.id,
            statusCode: result.statusCode,
            retryAfterMs: result.retryAfterMs,
          },
          'Transient push delivery error; scheduling retry',
        );
        break;
      }
    }
  }

  if (retry > 0) {
    throw new Error(`Push delivery transient failure (${retry} device(s)): ${retryReason}`);
  }

  return { sent, gone, failed, retry };
}

/**
 * Processes notification.
 */
export async function processNotification(job: Job): Promise<void> {
  switch (job.name) {
    case 'send-email': {
      const data = job.data as SendEmailJobData;
      const { deliveryId, userId, email: providedEmail, title, body, link, tenantId, type } = data;
      const claimed = deliveryId
        ? await repo.claimNotificationDelivery(deliveryId, 'EMAIL', {
            maxAttempts: MAX_DELIVERY_ATTEMPTS,
          })
        : null;

      if (deliveryId && !claimed) {
        return;
      }

      try {
        if (userId) {
          const active = await isRecipientActiveForDelivery(userId, tenantId);
          if (!active) {
            if (claimed?.claimToken) {
              await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
                status: 'SKIPPED',
                lastError: 'Recipient inactive or membership revoked',
              });
            }
            return;
          }

          if (type) {
            const catalogEntry = getCatalogEntry(type);
            const category = catalogEntry?.category ?? 'SYSTEM';
            const isCritical = Boolean(
              catalogEntry?.isCritical || catalogEntry?.severity === 'CRITICAL',
            );
            if (!isCritical) {
              const prefs = await repo.getPreferences(userId, tenantId);
              const pref = prefs.find((p) => p.category === category);
              if (
                pref &&
                (!pref.channelEmail ||
                  isWithinQuietHours(
                    pref.quietHoursStart,
                    pref.quietHoursEnd,
                    pref.timezone ?? 'UTC',
                  ))
              ) {
                if (claimed?.claimToken) {
                  await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
                    status: 'SKIPPED',
                    lastError: 'Email suppressed by current user preferences',
                  });
                }
                return;
              }
            }
          }
        }

        let targetEmail = providedEmail;

        if (!targetEmail && userId) {
          const [user] = await db
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, userId));
          targetEmail = user?.email;
        }

        if (!targetEmail) {
          logger.warn(
            { jobId: job.id, userId },
            'Skipping notification email: recipient email not found',
          );
          if (claimed?.claimToken) {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: 'FAILED',
              lastError: 'Recipient email not found',
            });
          }
          return;
        }

        const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #1a1a1a;">${title}</h2>
          <p style="color: #4a4a4a; font-size: 16px; line-height: 1.5;">${body}</p>
          ${
            link
              ? `<div style="margin-top: 24px;">
                  <a href="${link}" style="background-color: #2563eb; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 6px; display: inline-block;">View in App</a>
                </div>`
              : ''
          }
          <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 24px 0;" />
          <p style="color: #888888; font-size: 12px;">This is an automated notification from your account.</p>
        </div>
      `;

        const result = await sendEmail({
          to: targetEmail,
          subject: title,
          html,
          tenantId: tenantId ?? undefined,
        });

        if (claimed?.claimToken) {
          if (result.skippedSuppressed) {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: 'SKIPPED',
              lastError: 'Recipient email suppressed',
            });
          } else if (result.success) {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: 'ACCEPTED',
              providerReference: result.messageId ?? null,
              lastError: null,
              dispatchedAt: new Date(),
            });
          } else {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: claimed.attempts >= MAX_DELIVERY_ATTEMPTS ? 'FAILED' : 'PENDING',
              lastError: 'Email provider delivery failed',
            });
            throw new Error('Email provider delivery failed');
          }
        }

        logger.info({ jobId: job.id, userId, targetEmail }, 'Notification email sent successfully');
      } catch (err) {
        if (claimed?.claimToken) {
          await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
            status: claimed.attempts >= MAX_DELIVERY_ATTEMPTS ? 'FAILED' : 'PENDING',
            lastError: 'Notification email delivery error',
          });
        }
        throw err;
      }
      break;
    }

    case 'send-push': {
      const data = job.data as SendPushJobData;
      const claimed = data.deliveryId
        ? await repo.claimNotificationDelivery(data.deliveryId, 'PUSH', {
            maxAttempts: MAX_DELIVERY_ATTEMPTS,
          })
        : null;

      if (data.deliveryId && !claimed) {
        return;
      }

      try {
        if ((data.actorType ?? 'USER') === 'USER' && (data.actorId ?? data.userId)) {
          const active = await isRecipientActiveForDelivery(
            (data.actorId ?? data.userId)!,
            data.tenantId,
          );
          if (!active) {
            if (claimed?.claimToken) {
              await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
                status: 'SKIPPED',
                lastError: 'Recipient inactive or membership revoked',
              });
            }
            return;
          }
        }

        const pushResult = await handleSendPushJob(data, defaultSendPushDeps, (deviceOutcomes) =>
          job.updateData({ ...data, deviceOutcomes }),
        );
        if (claimed?.claimToken) {
          if (pushResult.sent > 0) {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: 'ACCEPTED',
              lastError: null,
              dispatchedAt: new Date(),
            });
          } else if (pushResult.failed > 0) {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: 'FAILED',
              lastError: 'Permanent push delivery failure',
            });
          } else {
            await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
              status: 'SKIPPED',
              lastError: 'No active push devices',
            });
          }
        }
      } catch (err) {
        if (claimed?.claimToken) {
          await repo.completeNotificationDelivery(claimed.id, claimed.claimToken, {
            status: claimed.attempts >= MAX_DELIVERY_ATTEMPTS ? 'FAILED' : 'PENDING',
            lastError: 'Notification push delivery error',
          });
        }
        throw err;
      }
      break;
    }

    case 'cleanup-notifications': {
      const deletedCount = await repo.cleanupOldNotifications(90);
      logger.info({ deletedCount }, 'Notification retention cleanup completed');
      break;
    }

    default: {
      logger.warn({ jobName: job.name, jobId: job.id }, 'Unknown notification job name');
    }
  }
}
