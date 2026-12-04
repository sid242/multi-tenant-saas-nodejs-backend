# DB ERD Guide: improved schema, naming map and permission scenarios

Diagrams are in the `erd/` files (`.mermaid`). Paste any file into mermaid.live (or a ```mermaid block in GitHub/Notion/Obsidian) to view it. They were generated from your real Drizzle schema (121 tables) and then overlaid with the agreed improvements, so every table and column you have today is there; changes are tagged in the attribute comments:

- `NEW` = added column or table
- `RENAMED from X` = naming convention fix
- `type was X` = type change (all timestamps become `timestamptz`, IPs `inet`, JSON `jsonb`)
- Entities with a `STATUS` row ("NEW TABLE") do not exist yet.
- Removed duplicate columns are listed in section 3 (they simply are not drawn).

| File                                 | Content                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `01_identity_tenancy`                | User, Session, Tenant, TenantMember, invitations, SSO, SCIM, settings (+ `TenantSsoDomain`, `UserSsoIdentity`)                   |
| `02_rbac_pbac_groups`                | AppRole, Permission, Policy, role/group policies, groups                                                                         |
| `03_org_hierarchy_scope_assignments` | **The new core:** Department, Shift, MemberDataScope, TenantGeoAccess, MemberHierarchy, EntityAssignment, Lead (reference table) |
| `04_geo_addresses`                   | geo master, `UserAddress` and `TenantAddress` (split of `Address`)                                                               |
| `05_billing`                         | plans, subscriptions, invoices, payments, entitlements                                                                           |
| `06_content_comms_system`            | files, API keys, webhooks, email templates, notifications, announcements, feature flags, analytics                               |
| `07_chat`, `08_whatsapp`             | chat and WhatsApp (chat FKs now declared)                                                                                        |
| `09_platform_audit_privacy`          | staff, support sessions, audit, privacy (+ `SupportAccessApproval`, `StaffSession`)                                              |
| `10_authorization_flow`              | one request from token to scoped SQL                                                                                             |

---

## 1. Actor column naming convention (decision)

Rule: **`<pastVerb>By<Entity>Id`**, where the suffix says exactly which table the column points to.

| Suffix          | Points to       | Use for                                                                                                         |
| --------------- | --------------- | --------------------------------------------------------------------------------------------------------------- |
| `...ByMemberId` | `TenantMember`  | everything a tenant member creates/changes in tenant data (anything that data scopes or the hierarchy apply to) |
| `...ByStaffId`  | `PlatformStaff` | platform staff actions                                                                                          |
| `...ByUserId`   | `User`          | global identity events (auth, chat, accepting an invitation before a member exists)                             |

Verbs: `created`, `updated`, `deleted`, `approved`, `requested`, `granted`, `invited`, `connected`, `pinned`. Bare `createdBy`, `updatedBy`, `createdById`, `ownerId` are not allowed. Role-style columns keep their role noun (`assignedMemberId`, `managerMemberId`, `recipientMemberId`, `ownerMemberId`).

Why members and not users: the hierarchy closure table (`MemberHierarchy`) and `EntityAssignment` are over `TenantMember` ids, so `resource.createdByMemberId $in actor.teamMemberIds` only works if the column is a member id. A user can belong to several tenants; a member id is tenant-specific.

### Rename map (current -> new)

| Table                               | Current                                                                  | New                                                          | Points to                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Lead                                | `createdBy`, `updatedBy`                                                 | `createdByMemberId`, `updatedByMemberId`                     | TenantMember                                                                              |
| Lead                                | `value`                                                                  | `valueMinor` (+ `currency`)                                  | n/a                                                                                       |
| File                                | `ownerId`                                                                | `ownerMemberId`                                              | TenantMember                                                                              |
| FileFolder, FileShare, FileVersion  | `createdBy`                                                              | `createdByMemberId`                                          | TenantMember                                                                              |
| Policy                              | `createdBy`, `updatedBy`                                                 | `createdByMemberId`, `updatedByMemberId`                     | TenantMember (platform policies: also add nullable `createdByStaffId`, CHECK exactly one) |
| ReportDefinition                    | `createdBy`                                                              | `createdByMemberId`                                          | TenantMember                                                                              |
| TenantAuditPolicy                   | `updatedBy`                                                              | `updatedByMemberId`                                          | TenantMember                                                                              |
| UserGroup                           | `createdBy`, `updatedBy`                                                 | `createdByMemberId`, `updatedByMemberId`                     | TenantMember                                                                              |
| UserGroupMember                     | `addedBy`                                                                | `addedByMemberId`                                            | TenantMember                                                                              |
| EmailTemplate, EmailTemplateVersion | `createdById`                                                            | `createdByMemberId`                                          | TenantMember                                                                              |
| TenantInvitation                    | `invitedByUserId`                                                        | `invitedByMemberId`                                          | TenantMember (`invitedByStaffId` and `acceptedByUserId` stay)                             |
| tenant_scim_tokens                  | `createdByUserId`                                                        | `createdByMemberId`                                          | TenantMember                                                                              |
| WhatsAppBusinessAccount             | `connectedBy`                                                            | `connectedByMemberId`                                        | TenantMember                                                                              |
| WhatsAppCampaign                    | `createdBy`                                                              | `createdByMemberId`                                          | TenantMember                                                                              |
| WhatsAppTemplate                    | `createdBy`, `updatedBy`                                                 | `createdByMemberId`, `updatedByMemberId`                     | TenantMember                                                                              |
| WhatsAppConversation                | `assignedStaffId` (it points to **User**, not PlatformStaff: misleading) | `assignedMemberId`                                           | TenantMember                                                                              |
| TenantEntitlementOverride           | `createdBy`                                                              | `createdByStaffId`                                           | PlatformStaff (verify: overrides are granted by platform staff)                           |
| Refund, SubscriptionChange          | `requestedBy`                                                            | `requestedByMemberId`                                        | TenantMember (verify what the text column holds today)                                    |
| ActivityFeed                        | `actorId`                                                                | `actorMemberId`                                              | TenantMember                                                                              |
| Session                             | `replacedBy`                                                             | `replacedBySessionId`                                        | Session                                                                                   |
| Address                             | `ownerType` + `ownerId`                                                  | split into `UserAddress.userId` and `TenantAddress.memberId` | User / TenantMember                                                                       |

Already correct (keep): `ApiKey.createdByMemberId`, `WebhookEndpoint.createdByMemberId`, `UsageEvent.actorMemberId`, `File.deletedByMemberId`, `Notification.recipientUserId/recipientMemberId/actorUserId`, `AuditLog.actorUserId/actorStaffId`, all `...StaffId` platform columns, chat `...ByUserId` columns (chat is user-based), `TenantMember.offboardedByMemberId/reassignedToMemberId`.

Migration pattern per column (expand/contract): add new column + FK (composite with `tenantId`) -> backfill (`User.id -> TenantMember.id` via `(tenantId, userId)`) -> dual-write -> switch reads -> drop old column.

## 2. Added FKs that were soft references

`TenantMember.managerMemberId`, `offboardedByMemberId`, `reassignedToMemberId`, `File.deletedByMemberId`, `FileFolder.parentId`, `Subscription.scheduledPlanId`, the chat/platform-chat `channelId` / `messageId` / `parentMessageId` composite FKs (they exist only in SQL today), `Lead.departmentId` / `shiftId`, `TenantMember.primaryDepartmentId` / `shiftId`.

## 3. Duplicate or unused columns removed from the diagrams

`Tenant`: `timezone`, `locale`, `currency`, `country`, `legalName`, `supportEmail` (live in `TenantSetting`). `TenantMember`: `department`, `departmentId`, `location`, `regionId`, `avatarUrl`. `File.isDeleted` (use `deletedAt`). `User.lastPasswordResetAt`. `Lead.departmentId`/`regionId` text (replaced by real FK and geo columns). Billing/growth columns that nothing uses (see Task J8) are still drawn so you can decide.

---

## 4. Do we need `departmentId` / geo on the user? No.

Three different things must not be mixed:

| Concept                                   | Where it lives                                                    | Used for access?                                                                                                     |
| ----------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Where the person lives** (address)      | `UserAddress` (optional)                                          | **Never.** Access is never derived from an address.                                                                  |
| **Org placement** (HR fact)               | `TenantMember.primaryDepartmentId`, `shiftId` (both **nullable**) | Only as a default: it adds that department/shift to the person's scope set and defaults new records' `departmentId`. |
| **Data scope grants** (what they may see) | `MemberDataScope` rows (DEPARTMENT / SHIFT / GEO) set by an admin | Yes, this is the source of truth.                                                                                    |

There is **no geo column on `TenantMember`** at all. Geo is a _scope grant_ (`MemberDataScope` with `dimension = GEO`) and a _property of the data_ (`Lead.stateGeoId` ...), not a property of the person.

### What happens when a member has no department, no shift, no geo, or no address?

Everything still works, and it fails safe:

| Policy template                | Needs                       | Member has none of it                                                                                                                          |
| ------------------------------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| OWN, ASSIGNED, OWN or ASSIGNED | nothing                     | works                                                                                                                                          |
| TEAM                           | `managerMemberId` chain     | works (a member with no reports sees only their own, via the self row depth 0)                                                                 |
| ALL                            | nothing                     | works                                                                                                                                          |
| DEPARTMENT                     | department in actor context | actor set is empty, so `resource.departmentId $in []` matches **nothing**: no access, never "everything"                                       |
| SHIFT, GEO                     | scope rows                  | same: matches nothing                                                                                                                          |
| Records with no department/geo | n/a                         | `departmentId`/`geoId` is `NULL`: reachable only through OWN, ASSIGNED, TEAM or ALL, never by a NULL = NULL accident (this is the Task C1 fix) |

Rules to implement:

1. Unresolved `actor.*` values make a condition evaluate to false (Task C1).
2. Tenant setting per module: `requireDepartmentOnCreate` / `requireGeoOnCreate` if you want every record tagged; otherwise the department defaults from the creator's `primaryDepartmentId` and geo comes from the record's own address/PIN (the **customer's** location, not the employee's).
3. Admin UI shows "No department / no region assigned: this person can only see own and assigned records" so it is visible, not mysterious.

---

## 5. Scenarios: what rows to create

Actor attributes available to policies: `actor.memberId`, `actor.tenantId`, `actor.teamMemberIds`, `actor.departmentIds`, `actor.shiftIds`, `actor.geoStateIds`, `actor.geoDistrictIds`, `actor.geoLocalityIds`. Resource attributes: `resource.createdByMemberId`, `assignedMemberId`, `departmentId`, `shiftId`, `stateGeoId`, `districtGeoId`, `localityGeoId`, `isConfidential`. Create and edit are different `Policy.action` values (`create`, `update`, `reassign`, ...). `ALL` is the condition `resource.tenantId $eq actor.tenantId` (an empty condition list evaluates to false by design).

### S1. Agent Amit: sees own or assigned leads; edits only assigned; cannot delete

- `TenantMember(Amit, managerMemberId = Meera)`, role `Agent`.
- Policies on role `Agent` (resource `leads`):
  - `create`: allow, `ALL` (server stamps `createdByMemberId`)
  - `read`: allow, `any: [ resource.createdByMemberId $eq actor.memberId, resource.assignedMemberId $eq actor.memberId ]` (template OWN_OR_ASSIGNED)
  - `update`: allow, `resource.assignedMemberId $eq actor.memberId`
  - no `delete` policy -> default deny.
- No `MemberDataScope` rows needed.

### S2. Manager Meera: whole team, can approve, cannot delete

- `Agent` members have `managerMemberId = Meera`; `MemberHierarchy` has rows (Meera, Amit, 1), (Meera, Sana, 1), (Meera, Meera, 0).
- Role `Manager` policies: `read`, `update`, `approve`: `any: [ resource.createdByMemberId $in actor.teamMemberIds, resource.assignedMemberId $in actor.teamMemberIds ]` (template TEAM). No `delete`.
- Moving Sana to another manager = change `managerMemberId`; the service rewrites the closure rows; no policy changes.

### S3. Regional head Rahul: only Gujarat

- `TenantGeoAccess(tenant, level 2, Gujarat)` and `(tenant, level 2, Maharashtra)` = contract boundary (checked when granting scopes and when tagging records).
- `MemberDataScope(Rahul, GEO, geoLevel 2, geoEntityId = Gujarat)`.
- Role `RegionalHead`, `read`/`update`: `resource.stateGeoId $in actor.geoStateIds` (template GEO). A scope set at city level uses `districtGeoId`/`localityGeoId` the same way; higher-level scopes are expanded to descendants when the actor context is built.
- Works the same in shared and dedicated databases because it is a plain column `IN`, no join to the geo schema.

### S4. Supervisor Karan: Support department, Night shift only

- `MemberDataScope(Karan, DEPARTMENT, Support)` and `(Karan, SHIFT, Night)`.
- Role `Supervisor`, `read`: `all: [ resource.departmentId $in actor.departmentIds, resource.shiftId $in actor.shiftIds ]`. Different dimensions are AND; several values of one dimension are OR (add Billing as a second department row and both departments' night tickets appear).

### S5. Auditor Neha: read everything, no changes, no export

- Role `Auditor`: `read` ALL, `export` ALL, no `create`/`update`/`delete`. Time-bound: `TenantMemberRole.validTo = +30 days`.
- Per-user exception without a new table: group `No exports` with `GroupPolicy -> Policy(action = export, effect = deny)`, add Neha to the group. (If you set the policy `enforced = true`, no higher-priority allow can override it.)

### S6. Member with no department, region or address (new)

- Role `Agent` only. S1 still works. If they are later given the `Supervisor` role without any `MemberDataScope` rows, DEPARTMENT/SHIFT policies match nothing: they see no department data and the admin UI shows the "no scope assigned" hint.

---

## 6. Person data: who owns phone, name, e-mail, avatar (`01b_person_data_ownership.mermaid`)

Rule: a fact about a person lives in **one** table. Other tables may hold tenant-specific facts, temporary hints, data about other people, or an immutable snapshot.

| Data                                                                    | Owner                                                                                            | Other places                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Name, avatar, login e-mail, personal phone (people who use tenant apps) | `User`                                                                                           | never copied to `TenantMember` / `TenantInvitation` |
| Business phone/e-mail inside one tenant                                 | `TenantMember.workPhone`, `workEmail` (renamed from `phone`)                                     | n/a                                                 |
| Invitee before a user exists                                            | `TenantInvitation.inviteeFirstName/LastName/WorkPhone` (renamed)                                 | cleared after acceptance                            |
| Internal staff                                                          | `PlatformStaff` (own identity, own credentials, `firstName`/`lastName` instead of `displayName`) | optional nullable link `userId` to `User`           |
| Customers, leads, WhatsApp contacts                                     | `Lead`, `WhatsAppContact`, address `phone`                                                       | not users                                           |
| Company contacts                                                        | `TenantSetting` (`supportEmail`), `Tenant.billingEmail`                                          | copies in `Tenant`/`TenantBranding` removed         |
| Who acted                                                               | `AuditLog.actorEmail`, `ActivityFeed.actor*`                                                     | immutable snapshots, allowed                        |

**Why platform staff stay separate:** staff have their own JWT secret, mandatory 2FA, own sessions and own permission catalog. Putting them in `User` would mix staff credentials into the customer identity store. Only the profile shape is aligned (`firstName`, `lastName`, optional E.164 `phoneNumber`, same normalization). Phone numbers are stored as E.164 only, with a partial unique index on `User.phoneNumber`.
