import type { Request } from 'express';

import type { Subscription, Tenant } from '@/db/schema/index';
import { AppError } from '@/lib/errors';

import { razorpayBillingProvider } from './providers/razorpay';

export interface CheckoutResult {
  checkoutUrl?: string;
  providerSubscriptionId?: string;
  providerOrderId?: string;
  keyId?: string;
  amountMinor?: number;
  currency?: string;
  planName?: string;
}

export interface WebhookResult {
  eventType: string;
  tenantId?: string;
  subscriptionId?: string;
  status?: string;
  metadata?: Record<string, unknown>;
}

export interface BillingProvider {
  name: string;
  createCheckout(tenant: Tenant, planKey: string): Promise<CheckoutResult>;
  cancel(subscription: Subscription): Promise<void>;
  parseWebhook(req: Request): Promise<WebhookResult>;
}

/**
 * Fallback manual billing provider for workspaces managed via offline invoicing or platform staff.
 */
export class ManualBillingProvider implements BillingProvider {
  public readonly name = 'manual';

  /** Creates checkout. */
  public async createCheckout(_tenant: Tenant, _planKey: string): Promise<CheckoutResult> {
    throw AppError.badRequest(
      'Automated checkout is not supported by manual billing provider. Please contact sales or platform staff.',
    );
  }

  /** Cancels the target value. */
  public async cancel(_subscription: Subscription): Promise<void> {
    // No-op for manual billing provider
  }

  /** Parses webhook. */
  public async parseWebhook(_req: Request): Promise<WebhookResult> {
    throw AppError.badRequest('Webhooks are not supported by manual billing provider');
  }
}

export const manualBillingProvider = new ManualBillingProvider();

/**
 * Retrieves billing provider.
 * @param providerName - Input parameter.
 */
export function getBillingProvider(providerName = 'manual'): BillingProvider {
  const normalized = providerName.toLowerCase();
  if (normalized === 'manual') {
    return manualBillingProvider;
  }
  if (normalized === 'razorpay') {
    return razorpayBillingProvider;
  }
  throw AppError.badRequest(`Unsupported billing provider: ${providerName}`);
}
