# Naming, Tenancy & Lifecycle Conventions

This document establishes repository-wide conventions for PostgreSQL schemas, columns, TypeScript models, and soft-delete vs. hard-delete semantics introduced in **Wave 2**.

---

## 1. Identifier Casing & Exception Table Registry

All PostgreSQL tables and columns created or maintained via Drizzle ORM use **PascalCase table names** (quoted identifiers in SQL, e.g. `"TenantMember"`, `"AuditLog"`) and **camelCase column names** (e.g. `"tenantId"`, `"createdByMemberId"`, `"createdAt"`), EXCEPT the following explicit schema/table exceptions:

| Schema / Table                            | Reason for Exception                                                            | Status              |
| :---------------------------------------- | :------------------------------------------------------------------------------ | :------------------ |
| `geo.*` (`geo_entities`, `geo_sync_runs`) | Dedicated spatial/administrative lookup schema built for bulk ingestion scripts | Permanent exception |
| `tenant_sso_configs`                      | Legacy enterprise SSO table preserved without breaking active migration history | Permanent exception |
| `tenant_scim_tokens`                      | Legacy SCIM provisioning token table paired with `tenant_sso_configs`           | Permanent exception |
| `tenant_secrets`                          | Dedicated envelope-encrypted key/secret table                                   | Permanent exception |

> Rule: All **new** tables in `src/db/schema/` MUST use PascalCase table names and camelCase column names.

---

## 2. Canonical Actor Column Rules (`L1`)

Always stamp **both** canonical membership/staff actor columns cleanly during the rolling transition window:

- **Tenant-scoped tables**:
  - Creators: `createdByMemberId` (composite FK `(tenantId, createdByMemberId)` -> `TenantMember(tenantId, id) ON DELETE SET NULL ("createdByMemberId")`)
  - Updaters: `updatedByMemberId`
  - Assignees: `assignedMemberId` (dual-written with legacy `assignedStaffId` where applicable during Wave 2/3)
  - Removers: `deletedByMemberId`
- **Platform-scoped tables**:
  - Creators / Operators: `createdByStaffId`, `assignedStaffId`, `approvedByStaffId` -> `PlatformStaff(id)`
- **Compatibility invariant**: Do **not** drop legacy `createdBy`, `updatedBy`, `ownerId`, or `assignedStaffId` columns in the same release as reader changes (follow **Expand -> Deploy -> Contract**).

---

## 3. Canonical Tenant Settings vs. Legacy Columns (`J2`)

`TenantSetting` is the canonical source of truth for regional, localization, and organizational contact preferences:

- Canonical owner: `TenantSetting` (`timezone`, `locale`, `currency`, `country`, `legalName`, `supportEmail`).
- Legacy compatibility mirrors: `Tenant` keeps matching columns updated via dual-write inside `provisionTenantTransaction`, `tenantsConfigService.updateTenantSettings`, and `platformTenantsService.updateTenant`.
- Distinct non-duplicate fields on `Tenant`:
  - `Tenant.region`: infrastructure deployment cluster / billing zone (distinct from `TenantSetting.country`).
  - `Tenant.dataRegion`: data-residency compliance bucket (distinct from country/timezone).
  - `Tenant.plan`: legacy plan label synchronized alongside `Subscription.planId`.
- User vs. Membership avatar & identity columns:
  - `User.avatarUrl`: personal user avatar across workspaces.
  - `TenantMember.avatarUrl`: workspace-specific directory/profile photo override.
  - `User.lastPasswordResetAt`: dedicated password-reset timestamp used in password-reset security telemetry.

---

## 4. Soft-Delete vs. Hard-Delete Policy (`J6`)

Tables follow one of three deliberate lifecycle strategies:

| Lifecycle Strategy            | Tables                                                                                                                       | Notes                                                                                                                                                             |
| :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Soft-delete (`deletedAt`)** | `User`, `Tenant`, `TenantMember`, `File`, `FileFolder`                                                                       | Queries MUST filter `isNull(deletedAt)`. Keep legacy `File.isDeleted` column synchronized until production audit confirms removal.                                |
| **Immutable / Append-only**   | `AuditLog`, `PlatformAuditLog`, `EmailMessage`, `PaymentEvent`, `SubscriptionEvent`, `WebhookDelivery`, `OutboxEvent`        | Protected by append-only rules/retention sweeps; never soft-deleted individually.                                                                                 |
| **Hard-delete + Audit Trail** | `Lead`, `Session`, `RefreshToken`, `VerificationToken`, `NotificationPreference`, `TenantInvitation` (or status transitions) | `Lead` remains hard-delete + audit event (`lead:deleted`) to preserve active query simplicity and guarantee zero stale soft-deleted rows leak into CRM pipelines. |

---

## 5. Enums & Free-Text `CHECK` Constraints (`J5`)

- Low-cardinality, fixed state machines SHOULD use PostgreSQL `pgEnum` (when brand new) OR explicit SQL `CHECK ("col" IN (...))` constraints (when expanding existing `text` columns without risky enum `ALTER TYPE` lock contention).
- Pre-existing historical tables where bad rows might exist in production use `CHECK (...) NOT VALID` on creation (e.g., `TenantMember_employmentType_check`) so migrations never abort mid-rollout, while immediately blocking invalid new writes.
- Token / recovery-code JSON columns (`twoFactorRecoveryCodes`) MUST use `jsonb`, never legacy `json`.

---

## 6. Tenant Table Registration & RLS Checklist (`J3/J4`)

Every new tenant-scoped table (`// scope: tenant`):

1. MUST have `tenantId` FK (`tenants.id`) and a leading composite index on `(tenantId, ...)` or a unique `(tenantId, id)` index.
2. MUST be appended in topological dependency order to `TENANT_TABLES` in `src/db/tenancy/tenant-tables.ts`.
3. MUST have PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) enabled via migration DDL (`generateTenantRlsDdl`).
4. MUST route all queries through `tenantDb()` inside a `withTenantTransaction(...)` or tenant request scope.
