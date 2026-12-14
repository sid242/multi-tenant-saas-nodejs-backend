import { env } from '@/config/env';
import { logger } from '@/config/logger';
import type { Invoice } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { createDownloadUrl } from '@/lib/s3';
import * as platformRepo from '@/modules/platform/platform.repository';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';
import { emailQueue } from '@/queues/index';

import type {
  CreateInvoiceDto,
  ListInvoicesQueryDto,
  ListPlatformInvoicesQueryDto,
} from './billing.dto';
import { billingRepo } from './billing.repository';
import type { InvoiceStatus } from './invoice.constants';

// ==========================================
// 6. Invoices Management
// ==========================================

/**
 * Retrieves tenant invoices.
 */
export async function getTenantInvoices(tenantId: string, query?: ListInvoicesQueryDto) {
  return billingRepo.findInvoicesByTenantId(tenantId, query);
}

/**
 * Retrieves tenant invoice by id.
 */
export async function getTenantInvoiceById(tenantId: string, invoiceId: string) {
  const invoice = await billingRepo.findInvoiceById(invoiceId);
  if (!invoice || invoice.tenantId !== tenantId) {
    throw AppError.notFound('Invoice not found');
  }
  return invoice;
}

/**
 * Downloads tenant invoice.
 */
export async function downloadTenantInvoice(tenantId: string, invoiceId: string) {
  const invoice = await getTenantInvoiceById(tenantId, invoiceId);

  let downloadUrl = invoice.pdfUrl;
  if (invoice.pdfUrl && !invoice.pdfUrl.startsWith('http')) {
    downloadUrl = await createDownloadUrl(invoice.pdfUrl, 300, {
      filename: `invoice-${invoice.invoiceNumber}.pdf`,
      disposition: 'attachment',
    });
  }

  return {
    invoiceNumber: invoice.invoiceNumber,
    downloadUrl: downloadUrl ?? null,
    invoice,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMinorAmount(amountMinor: number, currency: string): string {
  const code = (currency || 'INR').toUpperCase();
  const major = (amountMinor / 100).toFixed(2);
  return `${code} ${major}`;
}

/**
 * Renders a self-contained printable HTML receipt for any invoice record.
 */
export function renderInvoiceReceiptHtml(invoice: Invoice) {
  const currency = invoice.currency || 'INR';
  const customerName = escapeHtml(invoice.customerSnapshot?.name || 'Workspace');
  const customerEmail = escapeHtml(invoice.customerSnapshot?.email || '');
  const issuedDate = invoice.createdAt
    ? new Date(invoice.createdAt).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '';
  const paidDate = invoice.paidAt
    ? new Date(invoice.paidAt).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Unpaid';

  const lineItemsRows = (invoice.lineItems ?? [])
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.description)}</td>
        <td style="text-align:right">${item.quantity}</td>
        <td style="text-align:right">${escapeHtml(formatMinorAmount(item.unitPriceCents, currency))}</td>
        <td style="text-align:right">${escapeHtml(formatMinorAmount(item.totalCents, currency))}</td>
      </tr>`,
    )
    .join('');

  const taxRows = (invoice.taxBreakdown ?? [])
    .map(
      (tax) => `
      <tr>
        <td colspan="3" style="text-align:right;color:#555">${escapeHtml(tax.name)} (${tax.ratePercent}%)</td>
        <td style="text-align:right">${escapeHtml(formatMinorAmount(tax.amountMinor, currency))}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #111827; margin: 40px; }
    .container { max-width: 720px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; padding: 32px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 24px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #ecfdf5; color: #065f46; }
    table { width: 100%; border-collapse: collapse; margin-top: 24px; }
    th, td { padding: 10px 8px; border-bottom: 1px solid #e5e7eb; text-align: left; font-size: 14px; }
    th { color: #6b7280; font-weight: 600; }
    .total-row td { font-weight: 700; font-size: 16px; border-top: 2px solid #111827; border-bottom: none; }
    @media print { body { margin: 0; } .no-print { display: none; } .container { border: none; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <h1 style="margin:0 0 4px 0;font-size:22px;">Tax Invoice / Receipt</h1>
        <div style="color:#6b7280;font-size:14px;">Invoice #${escapeHtml(invoice.invoiceNumber)}</div>
      </div>
      <div style="text-align:right;">
        <span class="badge">${escapeHtml(invoice.status)}</span>
        <div style="color:#6b7280;font-size:13px;margin-top:8px;">Issued: ${escapeHtml(issuedDate)}</div>
        <div style="color:#6b7280;font-size:13px;">Paid: ${escapeHtml(paidDate)}</div>
      </div>
    </div>
    <div>
      <div style="font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;">Billed To</div>
      <div style="font-weight:600;margin-top:4px;">${customerName}</div>
      ${customerEmail ? `<div style="color:#4b5563;font-size:14px;">${customerEmail}</div>` : ''}
    </div>
    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th style="text-align:right">Qty</th>
          <th style="text-align:right">Unit Price</th>
          <th style="text-align:right">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${lineItemsRows}
        <tr>
          <td colspan="3" style="text-align:right;color:#555">Subtotal</td>
          <td style="text-align:right">${escapeHtml(formatMinorAmount(invoice.subtotalMinor || invoice.amountCents, currency))}</td>
        </tr>
        ${taxRows || (invoice.taxCents > 0 ? `<tr><td colspan="3" style="text-align:right">Tax</td><td style="text-align:right">${escapeHtml(formatMinorAmount(invoice.taxCents, currency))}</td></tr>` : '')}
        <tr class="total-row">
          <td colspan="3" style="text-align:right">Total</td>
          <td style="text-align:right">${escapeHtml(formatMinorAmount(invoice.totalCents, currency))}</td>
        </tr>
      </tbody>
    </table>
    <div class="no-print" style="margin-top:24px;text-align:right;">
      <button onclick="window.print()" style="padding:8px 16px;border:1px solid #d1d5db;border-radius:6px;background:#111827;color:#fff;cursor:pointer;">Print / Save as PDF</button>
    </div>
  </div>
</body>
</html>`;

  return {
    invoiceNumber: invoice.invoiceNumber,
    html,
  };
}

/**
 * Renders a self-contained printable HTML receipt for a tenant invoice.
 */
export async function renderTenantInvoiceReceiptHtml(tenantId: string, invoiceId: string) {
  const invoice = await getTenantInvoiceById(tenantId, invoiceId);
  return renderInvoiceReceiptHtml(invoice);
}

/**
 * Renders a self-contained printable HTML receipt for a platform invoice.
 */
export async function renderPlatformInvoiceReceiptHtml(invoiceId: string) {
  const invoice = await getPlatformInvoiceById(invoiceId);
  return renderInvoiceReceiptHtml(invoice);
}

/**
 * Queues an invoice email notification to the tenant's billing/owner contacts.
 */
export async function queueInvoiceGeneratedEmail(invoice: Invoice): Promise<void> {
  try {
    const tenant = await tenantsRepo.findTenantById(invoice.tenantId);
    const sub = await billingRepo.findTenantSubscription(invoice.tenantId).catch(() => null);
    const members = await tenantsRepo.findTenantMembers(invoice.tenantId).catch(() => []);

    const activeMembers = (members ?? []).filter((m) => m.status === 'ACTIVE');
    const ownerEmails = activeMembers
      .filter((m) => m.role === 'OWNER')
      .map((m) => m.email)
      .filter(Boolean);
    const fallbackMemberEmails =
      ownerEmails.length > 0
        ? ownerEmails
        : activeMembers
            .slice(0, 1)
            .map((m) => m.email)
            .filter(Boolean);

    const candidateEmails = [
      invoice.customerSnapshot?.email,
      sub?.billingEmail,
      ...fallbackMemberEmails,
    ]
      .filter((e): e is string => Boolean(e && e.trim()))
      .map((e) => e.trim().toLowerCase())
      .filter((e) => !e.endsWith('@example.com'));

    const recipients = [...new Set(candidateEmails)];
    if (recipients.length === 0) return;

    const currency = invoice.currency || 'INR';
    const issuedDate = invoice.createdAt
      ? new Date(invoice.createdAt).toLocaleDateString('en-IN', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
    const paidDate = invoice.paidAt
      ? new Date(invoice.paidAt).toLocaleDateString('en-IN', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : null;

    const lineItems = (invoice.lineItems ?? []).map((item) => ({
      description: item.description,
      quantity: item.quantity ?? 1,
      totalFormatted: formatMinorAmount(item.totalCents ?? 0, currency),
    }));

    const baseFrontend = (env.FRONTEND_URL || `${env.APP_PROTOCOL}://${env.PLATFORM_HOST}`).replace(
      /\/+$/,
      '',
    );
    const viewUrl = tenant?.slug ? `${baseFrontend}/w/${tenant.slug}/billing` : undefined;

    for (const to of recipients.slice(0, 3)) {
      await emailQueue
        .add(
          'invoice',
          {
            to,
            tenantId: invoice.tenantId,
            invoiceNumber: invoice.invoiceNumber,
            customerName: invoice.customerSnapshot?.name || tenant?.name || 'Workspace',
            status: invoice.status,
            amountFormatted: formatMinorAmount(invoice.totalCents, currency),
            subtotalFormatted: formatMinorAmount(
              invoice.subtotalMinor ?? invoice.amountCents,
              currency,
            ),
            taxFormatted: formatMinorAmount(invoice.taxCents, currency),
            issuedDate,
            paidDate,
            lineItems,
            viewUrl,
          },
          { jobId: `invoice-email-${invoice.id}-${to}` },
        )
        .catch((err) => {
          logger.warn({ err, invoiceId: invoice.id, to }, 'Failed to enqueue invoice email');
        });
    }
  } catch (err) {
    logger.warn({ err, invoiceId: invoice.id }, 'Failed to prepare invoice email notification');
  }
}

/**
 * Lists platform invoices.
 */
export async function listPlatformInvoices(query?: ListPlatformInvoicesQueryDto) {
  return billingRepo.listInvoicesForPlatform(query);
}

/**
 * Retrieves platform invoice by id.
 */
export async function getPlatformInvoiceById(invoiceId: string) {
  const invoice = await billingRepo.findInvoiceById(invoiceId);
  if (!invoice) throw AppError.notFound('Invoice not found');
  return invoice;
}

/**
 * Creates platform invoice.
 */
export async function createPlatformInvoice(
  actorStaffId: string,
  dto: CreateInvoiceDto,
  requestId?: string,
) {
  const created = await billingRepo.createInvoice({
    tenantId: dto.tenantId,
    planId: dto.planId,
    subscriptionId: dto.subscriptionId,
    amountCents: dto.amountCents,
    taxCents: dto.taxCents,
    currency: dto.currency,
    lineItems: dto.lineItems,
    billingPeriodStart: dto.billingPeriodStart,
    billingPeriodEnd: dto.billingPeriodEnd,
    dueDate: dto.dueDate,
    status: dto.status,
  });

  await platformRepo.logPlatformAction({
    actorStaffId,
    action: 'invoice.created',
    targetType: 'invoice',
    targetId: created.id,
    tenantId: dto.tenantId,
    metadata: {
      invoiceNumber: created.invoiceNumber,
      amountCents: created.amountCents,
      currency: created.currency,
    },
    requestId,
  });

  await queueInvoiceGeneratedEmail(created);

  return created;
}

/**
 * Updates invoice status.
 */
export async function updateInvoiceStatus(
  actorStaffId: string,
  invoiceId: string,
  status: InvoiceStatus,
  paidAt?: Date,
  requestId?: string,
) {
  const updated = await billingRepo.updateInvoiceStatus(invoiceId, status, paidAt);
  if (!updated) throw AppError.notFound('Invoice not found');

  await platformRepo.logPlatformAction({
    actorStaffId,
    action: 'invoice.status_updated',
    targetType: 'invoice',
    targetId: invoiceId,
    tenantId: updated.tenantId,
    metadata: { status, paidAt },
    requestId,
  });

  return updated;
}
