# SCIM token registry rollout

SCIM credentials belong in the primary identity registry. Token creation, listing,
lookup, rotation, revocation and usage updates all use that registry. Provisioning
opens the workspace database only after authenticating the token and checking that
the workspace is active. Dedicated database failures never fall back to shared storage.

## Existing dedicated workspaces

1. Freeze SCIM token management and SCIM provisioning at ingress. Drain old API
   replicas; they must not rotate or revoke tokens during this transfer.
2. Back up the primary registry and dedicated token inventories.
3. Run `node --import tsx src/scripts/backfill-scim-token-registry.ts --writes-frozen`
   with the configured migration/service credentials and dedicated secret access.
4. Resolve any identity/hash conflicts before proceeding. The tool preserves IDs,
   expiry and allowlists, never reactivates a primary revocation, and imports legacy
   revocations. It processes bounded batches and can be rerun after a failure.
5. Deploy all API replicas with central-registry operations. Verify create, authenticate,
   rotate (old token denied), revoke and inactive-workspace denial in both layouts.
6. Resume ingress. Retain legacy rows for this release; do not delete tables or tokens
   as part of the expand deployment.

Do not roll back to replicas that manage credentials in dedicated storage after token
management resumes. A rollback needs another freeze and reconciliation of central
rotation/revocation state first. Copying stale legacy rows over central state is unsafe.

The tool reports workspace IDs and counts only, never token hashes or raw credentials.
It requires access to every configured dedicated database; an unavailable workspace
aborts the run and must be retried before declaring the transfer complete.
