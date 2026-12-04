/** Tenant rooms are shared by scoped readers; record data must travel through authorized HTTP. */
export function whatsAppInvalidation(context: { tenantId: string }) {
  return { tenantId: context.tenantId, invalidated: true as const };
}
