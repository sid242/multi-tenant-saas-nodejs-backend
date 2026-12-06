import { invoices } from '@/db/schema/billing/invoices';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

// Only fields shared by the invoice and payment read paths are exposed.
export const billingResource = definePolicyResource({
  table: invoices,
  resource: 'billing',
  displayName: 'Billing & Subscriptions',
  description: 'Payment orders, invoices, and subscriptions',
  actions: ['read', 'manage', 'checkout', '*'],
  attributes: ['tenantId', 'currency', 'status'],
});
