-- Custom SQL migration file, put your code below! --
-- These registries are used before login and must never be exposed through
-- a tenant_app_role transaction, even on installations with legacy broad grants.
ALTER TABLE "TenantSsoDomain" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TenantSsoDomain" FORCE ROW LEVEL SECURITY;
CREATE POLICY "primary_identity_registry" ON "TenantSsoDomain"
  FOR ALL TO app_runtime, app_platform_role USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantSsoDomain" TO app_runtime, app_platform_role;
--> statement-breakpoint
ALTER TABLE "UserSsoIdentity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserSsoIdentity" FORCE ROW LEVEL SECURITY;
CREATE POLICY "primary_identity_registry" ON "UserSsoIdentity"
  FOR ALL TO app_runtime, app_platform_role USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "UserSsoIdentity" TO app_runtime, app_platform_role;
