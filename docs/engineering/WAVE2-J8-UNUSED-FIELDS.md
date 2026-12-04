# Wave 2 — `J8` Unused Column & Schema Cleanup Decisions

This register records the disposition of every schema column audited under **Wave 2 (J8)** across `src/db/schema/`, following the **Expand -> Deploy -> Contract** zero-downtime release gate.

> **Important**: No column is dropped in Wave 2 migrations (`0104`/`0105`). Unused or ambiguous columns are either **implemented in application code**, **explicitly kept with documented intent**, or **staged for Phase 3 Contract drop only after production data audits pass**.

---

## 1. Column Disposition Table

| Table / Column                                                                        | Disposition                                           | Details & Evidence                                                                                                                                                                                                                                                                                                                                                     |
| :------------------------------------------------------------------------------------ | :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WhatsAppBusinessAccount.tokenExpiresAt`                                              | **Implemented (Wave 2)**                              | Populated from Meta `/debug_token` `expires_at` / `data_access_expires_at` in `meta-cloud-api.provider.ts` & `whatsapp-onboarding.service.ts`; exposed as `tokenExpiresAt` + `tokenExpiringSoon` in `whatsapp-account.service.ts`; daily cron job `check-whatsapp-token-expiry` restricts expired accounts & logs warnings; surfaced in frontend `WhatsAppAccountTab`. |
| `TenantMemberRole.validFrom`, `validTo`, `grantedByMemberId`, `createdAt`             | **Implemented (Wave 2 / J9)**                         | Added in migration `0105`. Enforced in `rbac.repository.ts` (`getMemberRoles`, `countTenantOwners`) and `tenants.repository.ts` member queries; supported via `PATCH /tenants/:tenantId/members/:memberId/role` (`updateMemberRoleDto` + `MemberDrawer` expiration picker).                                                                                            |
| `Session.revokedAt`, `revokedReason`                                                  | **Implemented (Wave 2 / J9)**                         | Added in migration `0105`. Stamped on every revocation, logout, reuse detection, account suspension, and token rotation (`sessions.repository.ts`, `tokens.ts`).                                                                                                                                                                                                       |
| `TenantSetting.{timezone,locale,currency,country,legalName,supportEmail}`             | **Implemented Canonical Owner (Wave 2 / J2)**         | Seeded on provisioning and dual-written to `Tenant` on updates; `tenantsCoreService.getTenantDetails` & `platform.repository.ts` read canonical `COALESCE(TenantSetting.*, Tenant.*)`.                                                                                                                                                                                 |
| `Tenant.{timezone,locale,currency,country,legalName,supportEmail}`                    | **Deprecated Read Path (Keep During Rolling Window)** | Dual-written for rolling replica compatibility. Scheduled for Contract drop only in Wave 5/6 after all readers move exclusively to `TenantSetting`.                                                                                                                                                                                                                    |
| `TenantMember.department`, `TenantMember.regionId`                                    | **Keep (Compatibility Labels)**                       | Free-text compatibility columns intentionally preserved alongside canonical org `departmentId` / `region` structures. Do NOT reinterpret or drop without HR backfill verification.                                                                                                                                                                                     |
| `File.isDeleted`                                                                      | **Keep (Compatibility Boolean)**                      | Dual-written alongside canonical `File.deletedAt` so older queries remain compatible. Contract drop deferred until production `COUNT(*)` drift check confirms `0` divergence.                                                                                                                                                                                          |
| `User.lastPasswordResetAt`                                                            | **Keep (Security Telemetry)**                         | Distinct password-reset timestamp used for password reset tracking; do not conflate with `passwordChangedAt`.                                                                                                                                                                                                                                                          |
| `Tenant.avatarUrl` vs `TenantMember.avatarUrl` / `User.avatarUrl`                     | **Keep (Distinct Scopes)**                            | `User.avatarUrl` is global user profile photo; `TenantMember.avatarUrl` is workspace-specific directory override.                                                                                                                                                                                                                                                      |
| Legacy untyped actor columns (`createdBy`, `updatedBy`, `ownerId`, `assignedStaffId`) | **Keep (Phase 1 Compatibility)**                      | Kept synchronized by repository dual-writes across Wave 2/3. Scheduled for Phase 3 Contract drop only after production verification.                                                                                                                                                                                                                                   |
| `User.twoFactorRecoveryCodes`, `PlatformStaff.twoFactorRecoveryCodes`                 | **Upgraded (`json` -> `jsonb`)**                      | Upgraded in-place via `USING ...::jsonb` in migration `0105`.                                                                                                                                                                                                                                                                                                          |

---

## 2. Production Audit Queries Required Before Phase 3 Contract Drops (`J6 / J8`)

Before scheduling any Phase 3 Contract migration to drop legacy columns or unused indexes:

### A. Verify Legacy Column Non-Null / Divergence Counts

```sql
-- Check File.isDeleted vs deletedAt drift
SELECT count(*) FILTER (WHERE "isDeleted" = true AND "deletedAt" IS NULL) AS legacy_only,
       count(*) FILTER (WHERE "isDeleted" = false AND "deletedAt" IS NOT NULL) AS canonical_only
FROM "File";

-- Check TenantSetting vs Tenant preference drift
SELECT count(*) AS setting_drift
FROM "Tenant" t
LEFT JOIN "TenantSetting" ts ON ts."tenantId" = t."id"
WHERE t."timezone" IS DISTINCT FROM COALESCE(ts."timezone", t."timezone")
   OR t."locale" IS DISTINCT FROM COALESCE(ts."locale", t."locale")
   OR t."currency" IS DISTINCT FROM COALESCE(ts."currency", t."currency");

-- Check deprecated actor columns before dropping legacy createdBy/assignedStaffId
SELECT count(*) FILTER (WHERE "assignedStaffId" IS NOT NULL AND "assignedMemberId" IS NULL) AS wa_conv_unbackfilled
FROM "WhatsAppConversation";
```

### B. Verify Index Utilization Before Removing Any Index

```sql
SELECT schemaname, relname AS table_name, indexrelname AS index_name, idx_scan, idx_tup_read
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
  AND idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;
```

> Only drop zero-scan non-unique/non-constraint indexes after observing `pg_stat_user_indexes` across at least one full 30-day billing/analytics cycle in production.
