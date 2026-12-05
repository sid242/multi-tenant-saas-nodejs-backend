-- Expand phase: prepare policy-table RLS without enabling it on running replicas.
-- Enable and force RLS only after all tenant and platform policy queries use
-- the appropriate scoped database role in a subsequent deployment.
GRANT SELECT, INSERT, UPDATE, DELETE ON "Policy", "RolePolicy", "GroupPolicy", "PlatformRolePolicy"
  TO app_platform_role;
--> statement-breakpoint
GRANT SELECT ON "PlatformRole", "UserGroupPlatformRole" TO app_platform_role;
--> statement-breakpoint
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['Policy', 'RolePolicy', 'GroupPolicy'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
      AND tablename = table_name AND policyname = 'tenant_isolation_policy') THEN
      EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL TO tenant_app_role, app_runtime USING ("tenantId" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)', table_name);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
      AND tablename = table_name AND policyname = 'platform_bypass_policy') THEN
      EXECUTE format('CREATE POLICY platform_bypass_policy ON %I FOR ALL TO app_platform_role USING (true) WITH CHECK (true)', table_name);
    END IF;
  END LOOP;
END $$;
