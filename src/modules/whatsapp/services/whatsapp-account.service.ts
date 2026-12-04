import { and, eq, isNotNull } from 'drizzle-orm';

import { logger } from '@/config/logger';
import { whatsAppBusinessAccounts } from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import { metaWhatsAppProvider } from '../providers/meta-cloud-api.provider';
import * as accountRepo from '../repositories/whatsapp-account.repository';
import { getDecryptedAccountToken } from './whatsapp-onboarding.service';

export const WHATSAPP_TOKEN_EXPIRY_WARNING_MS = 7 * 24 * 3600 * 1000;

export interface WhatsAppAccountResponse {
  createdByMemberId?: string | null;
  updatedByMemberId?: string | null;
  departmentId?: string | null;
  shiftId?: string | null;
  canManage?: boolean;
  id: string;
  tenantId: string;
  wabaId: string;
  businessId?: string | null;
  displayName: string;
  connectionStatus: string;
  tokenExpiresAt?: Date | null;
  tokenExpiringSoon?: boolean;
  connectedAt?: Date | null;
  disconnectedAt?: Date | null;
  createdAt: Date;
}

/**
 * Retrieves account.
 * @param tenantId - Input parameter.
 */
export async function getAccount(tenantId: string): Promise<WhatsAppAccountResponse | null> {
  const account = await accountRepo.findAccountByTenantId(tenantId);
  if (!account) return null;

  const tokenExpiresAt = account.tokenExpiresAt ?? null;
  const tokenExpiringSoon = Boolean(
    tokenExpiresAt && tokenExpiresAt.getTime() <= Date.now() + WHATSAPP_TOKEN_EXPIRY_WARNING_MS,
  );

  return {
    id: account.id,
    tenantId: account.tenantId,
    wabaId: account.wabaId,
    businessId: account.businessId,
    displayName: account.displayName,
    connectionStatus: account.connectionStatus,
    tokenExpiresAt,
    tokenExpiringSoon,
    connectedAt: account.connectedAt,
    disconnectedAt: account.disconnectedAt,
    createdAt: account.createdAt,
    createdByMemberId: account.createdByMemberId,
    updatedByMemberId: account.updatedByMemberId,
    departmentId: account.departmentId,
    shiftId: account.shiftId,
    canManage: account.canManage === true,
  };
}

/**
 * Checks and flag expiring whats app tokens.
 * @param tenantId - Input parameter.
 */
export async function checkAndFlagExpiringWhatsAppTokens(
  tenantId: string,
): Promise<{ expiringSoon: number; restricted: number }> {
  const now = new Date();
  const warningCutoff = new Date(now.getTime() + WHATSAPP_TOKEN_EXPIRY_WARNING_MS);

  return withTenantTransaction(tenantId, async (tx) => {
    const accounts = await tx
      .select({
        id: whatsAppBusinessAccounts.id,
        wabaId: whatsAppBusinessAccounts.wabaId,
        tokenExpiresAt: whatsAppBusinessAccounts.tokenExpiresAt,
      })
      .from(whatsAppBusinessAccounts)
      .where(
        and(
          eq(whatsAppBusinessAccounts.tenantId, tenantId),
          eq(whatsAppBusinessAccounts.connectionStatus, 'CONNECTED'),
          isNotNull(whatsAppBusinessAccounts.tokenExpiresAt),
        ),
      );

    let expiringSoon = 0;
    let restricted = 0;

    for (const account of accounts) {
      if (!account.tokenExpiresAt) continue;
      if (account.tokenExpiresAt.getTime() <= now.getTime()) {
        await tx
          .update(whatsAppBusinessAccounts)
          .set({ connectionStatus: 'RESTRICTED', updatedAt: now })
          .where(
            and(
              eq(whatsAppBusinessAccounts.tenantId, tenantId),
              eq(whatsAppBusinessAccounts.id, account.id),
            ),
          );
        restricted++;
        logger.warn(
          { tenantId, accountId: account.id, wabaId: account.wabaId },
          '[ALERT] WhatsApp Business access token has expired; account marked RESTRICTED',
        );
      } else if (account.tokenExpiresAt.getTime() <= warningCutoff.getTime()) {
        expiringSoon++;
        logger.warn(
          {
            tenantId,
            accountId: account.id,
            wabaId: account.wabaId,
            tokenExpiresAt: account.tokenExpiresAt.toISOString(),
          },
          '[WARN] WhatsApp Business access token expires within 7 days',
        );
      }
    }

    return { expiringSoon, restricted };
  });
}

/**
 * Retrieves phone numbers.
 * @param tenantId - Input parameter.
 * @param readOnly - Input parameter.
 */
export async function getPhoneNumbers(tenantId: string, readOnly = false) {
  return accountRepo.listPhoneNumbers(tenantId, undefined, readOnly);
}

/**
 * Sets default phone number.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param phoneNumberId - Input parameter.
 */
export async function setDefaultPhoneNumber(
  tenantId: string,
  userId: string,
  phoneNumberId: string,
): Promise<void> {
  const phone = await accountRepo.findPhoneNumberById(tenantId, phoneNumberId);
  if (!phone) {
    throw AppError.notFound('Phone number not found', {
      code: 'WHATSAPP_PHONE_NUMBER_NOT_FOUND',
    });
  }

  await accountRepo.setDefaultPhoneNumber(tenantId, phone.phoneNumberId);

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:phone_number:default_updated',
    entityType: 'whatsapp_phone_number',
    entityId: phone.id,
    metadata: { phoneNumberId: phone.phoneNumberId, displayPhoneNumber: phone.displayPhoneNumber },
  });
}

/**
 * Sets phone number enabled.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 * @param isEnabled - Input parameter.
 */
export async function setPhoneNumberEnabled(
  tenantId: string,
  userId: string,
  id: string,
  isEnabled: boolean,
) {
  const updated = await accountRepo.updatePhoneNumberStatus(tenantId, id, isEnabled);
  if (!updated) {
    throw AppError.notFound('Phone number not found', {
      code: 'WHATSAPP_PHONE_NUMBER_NOT_FOUND',
    });
  }

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:phone_number:status_updated',
    entityType: 'whatsapp_phone_number',
    entityId: id,
    metadata: { isEnabled },
  });

  return updated;
}

/**
 * Disconnects account.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param accountId - Input parameter.
 */
export async function disconnectAccount(tenantId: string, userId: string, accountId: string) {
  if (!(await accountRepo.assertDisconnectAllowed(tenantId, accountId)))
    throw AppError.notFound('WhatsApp account not found');
  // 1. Unsubscribe WABA webhooks if credentials are still present
  try {
    const { account, accessToken } = await getDecryptedAccountToken(tenantId, undefined, accountId);
    if (account?.wabaId && accessToken) {
      await metaWhatsAppProvider.unsubscribeWabaWebhooks(account.wabaId, accessToken);
    }
  } catch {
    // If already disconnected or credentials unavailable, proceed to local cleanup
  }

  // 2. Mark account DISCONNECTED, wipe token, and update registry
  const disconnected = await accountRepo.disconnectAccount(tenantId, accountId);
  if (!disconnected) {
    throw AppError.notFound('WhatsApp account not found', {
      code: 'WHATSAPP_ACCOUNT_NOT_FOUND',
    });
  }

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:account:disconnected',
    entityType: 'whatsapp_account',
    entityId: accountId,
  });

  return { success: true };
}

/**
 * Handles refresh account status.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 */
export async function refreshAccountStatus(tenantId: string, userId: string) {
  const { account, accessToken } = await getDecryptedAccountToken(tenantId);
  const remoteNumbers = await metaWhatsAppProvider.getPhoneNumbers(account.wabaId, accessToken);

  for (const p of remoteNumbers) {
    await accountRepo.upsertPhoneNumber({
      tenantId,
      businessAccountId: account.id,
      phoneNumberId: p.id,
      displayPhoneNumber: p.displayPhoneNumber,
      verifiedName: p.verifiedName || p.displayPhoneNumber,
      qualityRating: p.qualityRating,
      messagingLimit: p.messagingLimit,
      isDefault: false,
      isEnabled: true,
      registrationStatus: p.codeVerificationStatus || 'CONNECTED',
    });
  }

  await logSecurityEvent({
    tenantId,
    userId,
    action: 'whatsapp:account:refreshed',
    entityType: 'whatsapp_account',
    entityId: account.id,
    metadata: { phoneNumbersRefreshed: remoteNumbers.length },
  });

  return { success: true, count: remoteNumbers.length };
}
