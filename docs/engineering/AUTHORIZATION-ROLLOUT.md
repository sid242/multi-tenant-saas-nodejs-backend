# Authorization follow-up and deployment

Updated 7 December 2026 on `feature/authorization-pbac` in both repositories.

## Implemented behavior

- Policy fields derive types from module tables. Guards accept declared resource/action names. The enforcement-coverage test checks each advertised action against domain middleware or engine calls; it is a static architecture check, not a complete route execution audit. The unused tenant `delete` action was removed; tenant closure uses `close`.
- File-only `visibility` and department-only `code` require an `all` branch with a positive `resource.targetType` equality. Other branches cannot borrow a selector. The shared registry and policy UI expose the discriminator and field restrictions. Stored invalid denies fail closed. Trees have a global fifty-node and five-level limit.
- Geography projections retain numeric types, null file/folder scopes stay null, and date literals retain their PostgreSQL encoders. SQL list filtering and record evaluation share trusted request environment values.
- Platform policies support record targets and SQL list/count filtering for `tenants`, `platform_staff`, `platform_users`, `platform_groups`, `platform_roles`, and `platform_audit`. The registry endpoint advertises exactly these fields. Record loads come from the database; updates check existing and proposed state, including lifecycle transitions. List responses cannot succeed if their repository omits policy scoping. Unsupported aggregate/create surfaces fail closed when a record policy applies. Other platform permissions support unconditional policies; cross-table billing and aggregate/control-plane operations do not advertise record conditions.
- Explanations resolve permission aliases, ask for an operation when one permission protects several operations, and optionally load a stored record by `recordId` and `targetType`. Membership, account/workspace state, module availability, RBAC and PBAC are checked. They do not replace route-specific validation, grantability or business guards. Owners still cannot explain a foreign workspace record as accessible.
- Organization record assignments and the Hierarchy page support leads, files/folders, groups, addresses, reports, email templates, support tickets, chat channels, developer keys/webhooks and WhatsApp accounts/contacts/templates/campaigns/conversations. The backend checks workspace ownership, read/mutation RBAC, org policy and target record policy; a dedicated access endpoint supplies the mutation controls. Assignment mutations are audited. `$assignedTo` uses active EntityAssignment rows in both SQL and individual-record evaluation. Existing policy template identifiers are retained.
- Leads now have a real permission catalogue, explicit route RBAC and permission-aware record mutation flags. Reassignment and confidentiality changes require their corresponding permissions as well as PBAC. Synchronize the RBAC catalogue with the existing bootstrap procedure before rollout. These permissions do not grant themselves to custom roles.
- Shift hours remain schedule information. They are not access windows.

## Variant examples

A private-file rule must explicitly select files:

```json
{
  "all": [
    { "attribute": "resource.targetType", "operator": "$eq", "value": "File" },
    { "attribute": "resource.visibility", "operator": "$eq", "value": "PRIVATE" }
  ]
}
```

Use `FileFolder` for folders and `Department` / `Shift` for organization records. Generic organization operations use `Workspace`. A department-code rule needs the `Department` selector. Audit and repair existing rules before deploying stricter validation; do not automatically rewrite a deny or turn it off.

## Saved-policy audit

Run against the intended environment with its normal configured database routing:

```sh
npm run pbac:audit -- --all-databases
```

This reads the primary and every non-deleted dedicated workspace database, one at a time, using the platform policy database role. It reports counts, invalid policy metadata and ENABLE/FORCE RLS state without printing credentials or condition bodies. Any invalid saved policy or database failure exits nonzero. An unreachable dedicated database is a failed audit, not an empty result. Dedicated policy records are audited even though current policy repository traffic uses the primary cluster.

## Existing-workspace defaults

Preview first:

```sh
npm run pbac:backfill-defaults -- --all
npm run pbac:backfill-defaults -- --tenant=<workspace-uuid>
```

Apply the reviewed target set explicitly:

```sh
npm run pbac:backfill-defaults -- --tenant=<workspace-uuid> --apply
```

`--all --apply` is also available. Any workspace with an existing policy, including an inactive policy, is skipped to preserve configured restrictions. An empty workspace receives three baseline wildcard allows bound only to the active system Admin, Member and Viewer roles; RBAC remains the upper bound. The operation locks the workspace, writes all policies/bindings and its platform audit event atomically, then invalidates authorization caches. Repeated applies do not add duplicate policies. Custom roles still require an explicit policy decision. The system audit retains the workspace UUID as targetId/metadata so append-only audit records survive workspace deletion.

## RLS cutover

Migration 0111 prepares the policy-table roles and policies. It does not activate FORCE RLS automatically because older API/worker revisions use unscoped queries.

1. Apply migrations and synchronize the RBAC catalogue.
2. Run the full saved-policy audit in the target environment and repair invalid policies.
3. Preview and explicitly apply defaults only for the reviewed empty workspaces.
4. Roll out this API/worker revision and remove every old replica.
5. Run `deploy/manual/activate-policy-rls.sql` with the migration role on every database storing policy tables.
6. Repeat the fleet audit; confirm ENABLE and FORCE are true for all three tables and run tenant/platform smoke checks.

The December 7 verification used isolated shared and dedicated Docker databases. It does not attest to production database contents or replica state. Production cutover remains an operator action after these prerequisites.

Full local preflight passed on December 7: typecheck, lint, 881 tests passed with 2 skipped, build, and migration consistency check. The password-hasher recovery test uses controlled worker responses so the authorization suite can run without a timing-dependent failure under load.
