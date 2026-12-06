-- Manual contract step after migration 0111, a clean saved-policy audit, and
-- removal of every API/worker replica that uses unscoped policy queries.
-- Apply with the migration role to each database that stores policy records.
BEGIN;

DO $$
DECLARE
  target_table text;
  policy_name text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY['Policy', 'RolePolicy', 'GroupPolicy'] LOOP
    FOREACH policy_name IN ARRAY ARRAY['tenant_isolation_policy', 'platform_bypass_policy'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = target_table AND policyname = policy_name
      ) THEN
        RAISE EXCEPTION 'Missing %.% before policy RLS activation', target_table, policy_name;
      END IF;
    END LOOP;
  END LOOP;
END $$;

ALTER TABLE "Policy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Policy" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RolePolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RolePolicy" FORCE ROW LEVEL SECURITY;
ALTER TABLE "GroupPolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GroupPolicy" FORCE ROW LEVEL SECURITY;

COMMIT;
