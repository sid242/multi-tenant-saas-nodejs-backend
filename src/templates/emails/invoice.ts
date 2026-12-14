import { baseLayout, type EmailBranding } from './base';
import type { EmailTemplateResult } from './welcome';

export interface InvoiceEmailLineItem {
  description: string;
  quantity: number;
  totalFormatted: string;
}

export interface RenderInvoiceEmailOptions {
  invoiceNumber: string;
  customerName?: string;
  status: string;
  amountFormatted: string;
  subtotalFormatted: string;
  taxFormatted: string;
  issuedDate: string;
  paidDate?: string | null;
  lineItems?: InvoiceEmailLineItem[];
  viewUrl?: string;
  branding?: EmailBranding;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderInvoiceEmail({
  invoiceNumber,
  customerName,
  status,
  amountFormatted,
  subtotalFormatted,
  taxFormatted,
  issuedDate,
  paidDate,
  lineItems = [],
  viewUrl,
  branding,
}: RenderInvoiceEmailOptions): EmailTemplateResult {
  const safeInvoiceNumber = escapeHtml(invoiceNumber);
  const safeCustomerName = escapeHtml(customerName || 'Workspace');
  const safeStatus = escapeHtml(status);
  const safeAmount = escapeHtml(amountFormatted);
  const safeSubtotal = escapeHtml(subtotalFormatted);
  const safeTax = escapeHtml(taxFormatted);
  const safeIssued = escapeHtml(issuedDate);
  const safePaid = paidDate ? escapeHtml(paidDate) : null;

  const subject = `Invoice ${invoiceNumber} (${amountFormatted})`;
  const previewText = `Invoice ${invoiceNumber} for ${amountFormatted} — Status: ${status}`;

  const rowsHtml = lineItems
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;">${escapeHtml(item.description)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;text-align:center;">${item.quantity}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;text-align:right;">${escapeHtml(item.totalFormatted)}</td>
      </tr>`,
    )
    .join('');

  const bodyContent = `
    <h2>Invoice ${safeInvoiceNumber}</h2>
    <p>Hello ${safeCustomerName},</p>
    <p>An invoice has been generated for your workspace. Here are the summary details:</p>
    <div class="notice">
      <p><strong>Invoice #:</strong> ${safeInvoiceNumber}</p>
      <p><strong>Status:</strong> ${safeStatus}</p>
      <p><strong>Issued Date:</strong> ${safeIssued}</p>
      ${safePaid ? `<p><strong>Paid Date:</strong> ${safePaid}</p>` : ''}
      <p><strong>Total Amount:</strong> ${safeAmount}</p>
    </div>
    ${
      rowsHtml
        ? `<table style="width:100%;border-collapse:collapse;margin:16px 0;">
            <thead>
              <tr>
                <th style="text-align:left;padding:8px 0;border-bottom:2px solid #e5e7eb;font-size:12px;text-transform:uppercase;color:#6b7280;">Description</th>
                <th style="text-align:center;padding:8px 0;border-bottom:2px solid #e5e7eb;font-size:12px;text-transform:uppercase;color:#6b7280;">Qty</th>
                <th style="text-align:right;padding:8px 0;border-bottom:2px solid #e5e7eb;font-size:12px;text-transform:uppercase;color:#6b7280;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr>
                <td colspan="2" style="padding:8px 0;text-align:right;font-size:13px;color:#6b7280;">Subtotal</td>
                <td style="padding:8px 0;text-align:right;font-size:13px;">${safeSubtotal}</td>
              </tr>
              <tr>
                <td colspan="2" style="padding:8px 0;text-align:right;font-size:13px;color:#6b7280;">Tax</td>
                <td style="padding:8px 0;text-align:right;font-size:13px;">${safeTax}</td>
              </tr>
              <tr>
                <td colspan="2" style="padding:10px 0;text-align:right;font-weight:700;font-size:15px;">Total</td>
                <td style="padding:10px 0;text-align:right;font-weight:700;font-size:15px;">${safeAmount}</td>
              </tr>
            </tbody>
          </table>`
        : ''
    }
    ${
      viewUrl
        ? `<p style="margin-top:20px;"><a class="button" href="${escapeHtml(viewUrl)}">View &amp; Print Invoice</a></p>`
        : ''
    }
  `;

  return {
    subject,
    html: baseLayout({ title: subject, previewText, bodyContent, branding }),
  };
}
