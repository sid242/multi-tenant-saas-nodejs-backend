const reservedRoleKeys = new Set(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']);

/** Display names must never participate in authorization decisions. */
export function canonicalTenantRoleKey(role: {
  id: string;
  code: string | null;
  tenantId: string | null;
  isSystem: boolean;
  scope: string;
}): string {
  const key = role.code?.trim();
  if (role.isSystem && role.tenantId === null && role.scope === 'TENANT' && key) return key;
  if (!key || reservedRoleKeys.has(key.toUpperCase())) return `CUSTOM_${role.id}`;
  return key;
}
