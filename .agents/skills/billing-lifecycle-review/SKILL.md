---
name: billing-lifecycle-review
description: Review changes to refunds, invoices, provider webhooks and subscription entitlements.
---

# Billing lifecycle review

Trace the operator or tenant action through the typed frontend client, billing service, provider response, webhook and customer-visible balance or plan. Use the matching tests under test/razorpay* and the invoice renderer when relevant.

For refunds, distinguish reserved balance from processed amounts. Trace pending to failure, partial to full settlement, duplicate webhooks and the race between the synchronous response and webhook. Identify which transaction serializes each change and when external effects can safely retry.

For invoices, reconcile line items, aggregate tax and total across the list, detail and printable receipt. Include older rows without a tax breakdown. Report actual test results and any provider behavior that was only simulated.
