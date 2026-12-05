import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { db } from '@/config/db';
import { invoices, payments } from '@/db/schema';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

async function paymentTarget(req: Request) {
  const paymentId = z.string().uuid().parse(req.params?.id);
  const [record] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.tenantId, req.tenant!.id), eq(payments.id, paymentId)))
    .limit(1);
  return record ?? null;
}

async function invoiceTarget(req: Request) {
  const invoiceId = z.string().uuid().parse(req.params?.invoiceId);
  const [record] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.tenantId, req.tenant!.id), eq(invoices.id, invoiceId)))
    .limit(1);
  return record ?? null;
}

export const requireBillingReadTarget = requireResourcePolicy({
  resource: 'billing',
  action: 'read',
  getTargetResource: (req: Request) => ({ tenantId: req.tenant!.id }),
});

export const requireBillingManage = requireResourcePolicy({
  resource: 'billing',
  action: 'manage',
  getTargetResource: (req: Request) => ({
    ...(req.valid?.body ?? req.body),
    tenantId: req.tenant!.id,
  }),
});

export const requireBillingCheckout = requireResourcePolicy({
  resource: 'billing',
  action: 'checkout',
  getTargetResource: (req: Request) => ({
    ...(req.valid?.body ?? req.body),
    tenantId: req.tenant!.id,
  }),
});

export const requireBillingPaymentList = requireResourcePolicy({
  resource: 'billing',
  action: 'read',
});

export const requireBillingPaymentGet = requireResourcePolicy({
  resource: 'billing',
  action: 'read',
  getTargetResource: paymentTarget,
});

export const requireBillingInvoiceList = requireResourcePolicy({
  resource: 'billing',
  action: 'read',
});

export const requireBillingInvoiceGet = requireResourcePolicy({
  resource: 'billing',
  action: 'read',
  getTargetResource: invoiceTarget,
});
