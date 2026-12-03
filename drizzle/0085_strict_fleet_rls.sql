-- ==========================================================================
-- Enterprise Row-Level Security (RLS) Roles & Policy Hardening
-- ==========================================================================
DO $$
BEGIN
  -- 1. Tenant application runtime role (enforces RLS with app.tenant_id)
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tenant_app_role') THEN
    CREATE ROLE tenant_app_role NOSUPERUSER NOBYPASSRLS;
  END IF;

  -- 2. Platform operator & background worker role (bypasses RLS via policy)
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_platform_role') THEN
    CREATE ROLE app_platform_role NOSUPERUSER NOBYPASSRLS;
  END IF;

  -- 3. Base runtime role for standard API connections
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantBranding" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantBranding" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantBranding";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantBranding";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantBranding"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantBranding"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantBranding" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "AppRole" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "AppRole" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "AppRole";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "AppRole";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "AppRole"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR "tenantId" IS NULL))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "AppRole"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "AppRole" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantMember" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantMember" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantMember";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantMember";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantMember"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantMember"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantMember" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantInvitation" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantInvitation" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantInvitation";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantInvitation";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantInvitation"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantInvitation"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantInvitation" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "FileFolder" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "FileFolder" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "FileFolder";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "FileFolder";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "FileFolder"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "FileFolder"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "FileFolder" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "File" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "File" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "File";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "File";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "File"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "File"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "File" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "EmailTemplate" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "EmailTemplate" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "EmailTemplate";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "EmailTemplate";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "EmailTemplate"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "EmailTemplate"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "EmailTemplate" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantEmailConfig" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantEmailConfig" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantEmailConfig";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantEmailConfig";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantEmailConfig"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantEmailConfig"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantEmailConfig" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "Address" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "Address" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "Address";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "Address";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "Address"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING ((("ownerType" IN ('TENANT', 'MEMBER') AND "tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) OR ("tenantId" IS NULL AND "ownerType" = 'USER' AND "ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid)))
  WITH CHECK ((("ownerType" IN ('TENANT', 'MEMBER') AND "tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) OR ("tenantId" IS NULL AND "ownerType" = 'USER' AND "ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid)));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "Address"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "Address" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "UserGroup" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "UserGroup" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "UserGroup";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "UserGroup";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "UserGroup"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "UserGroup"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "UserGroup" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "AuditLog" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "AuditLog";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "AuditLog";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "AuditLog"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "AuditLog"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "AuditLog" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantAuditPolicy" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantAuditPolicy" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantAuditPolicy";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantAuditPolicy";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantAuditPolicy"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantAuditPolicy"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantAuditPolicy" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "tenant_sso_configs" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "tenant_sso_configs" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "tenant_sso_configs";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "tenant_sso_configs";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "tenant_sso_configs"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "tenant_sso_configs"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "tenant_sso_configs" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "tenant_scim_tokens" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "tenant_scim_tokens" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "tenant_scim_tokens";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "tenant_scim_tokens";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "tenant_scim_tokens"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "tenant_scim_tokens"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "tenant_scim_tokens" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantModule" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantModule" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantModule";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantModule";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantModule"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantModule"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantModule" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "OutboxEvent" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "OutboxEvent" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "OutboxEvent";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "OutboxEvent";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "OutboxEvent"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "OutboxEvent"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "OutboxEvent" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "Lead" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "Lead";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "Lead";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "Lead"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "Lead"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "Lead" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantSetting" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantSetting" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantSetting";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantSetting";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantSetting"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantSetting"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantSetting" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantSecurityPolicy" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantSecurityPolicy" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantSecurityPolicy";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantSecurityPolicy";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantSecurityPolicy"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantSecurityPolicy"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantSecurityPolicy" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "EmailSuppression" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "EmailSuppression" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "EmailSuppression";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "EmailSuppression";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "EmailSuppression"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "EmailSuppression"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "EmailSuppression" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "UsageEvent" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "UsageEvent" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "UsageEvent";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "UsageEvent";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "UsageEvent"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "UsageEvent"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "UsageEvent" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "UsageDaily" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "UsageDaily" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "UsageDaily";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "UsageDaily";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "UsageDaily"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "UsageDaily"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "UsageDaily" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ActivityFeed" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ActivityFeed" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ActivityFeed";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ActivityFeed";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ActivityFeed"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ActivityFeed"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ActivityFeed" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ReportDefinition" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ReportDefinition" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ReportDefinition";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ReportDefinition";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ReportDefinition"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ReportDefinition"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ReportDefinition" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "RolePermission" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "RolePermission" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "RolePermission";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "RolePermission";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "RolePermission"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (EXISTS (SELECT 1 FROM "AppRole" r WHERE r.id = "roleId" AND (r."tenantId" IS NULL OR r."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)))
  WITH CHECK (EXISTS (SELECT 1 FROM "AppRole" r WHERE r.id = "roleId" AND r."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "RolePermission"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "RolePermission" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "TenantMemberRole" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "TenantMemberRole" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "TenantMemberRole";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "TenantMemberRole";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "TenantMemberRole"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "TenantMemberRole"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantMemberRole" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "UserGroupMember" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "UserGroupMember" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "UserGroupMember";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "UserGroupMember";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "UserGroupMember"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "UserGroupMember"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "UserGroupMember" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "UserGroupRole" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "UserGroupRole" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "UserGroupRole";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "UserGroupRole";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "UserGroupRole"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (EXISTS (SELECT 1 FROM "UserGroup" g WHERE g.id = "groupId" AND g."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (EXISTS (SELECT 1 FROM "UserGroup" g WHERE g.id = "groupId" AND g."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "UserGroupRole"
  FOR ALL
  TO app_platform_role
  USING (true)

  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "UserGroupRole" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "FileShare" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "FileShare" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "FileShare";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "FileShare";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "FileShare"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "FileShare"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "FileShare" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "FileVersion" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "FileVersion" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "FileVersion";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "FileVersion";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "FileVersion"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "FileVersion"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "FileVersion" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "EmailTemplateVersion" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "EmailTemplateVersion" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "EmailTemplateVersion";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "EmailTemplateVersion";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "EmailTemplateVersion"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "EmailTemplateVersion"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "EmailTemplateVersion" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "EmailMessage" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "EmailMessage" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "EmailMessage";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "EmailMessage";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "EmailMessage"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "EmailMessage"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "EmailMessage" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ApiKey" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ApiKey" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ApiKey";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ApiKey";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ApiKey"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ApiKey"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ApiKey" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WebhookEndpoint" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WebhookEndpoint" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WebhookEndpoint";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WebhookEndpoint";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WebhookEndpoint"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WebhookEndpoint"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WebhookEndpoint" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WebhookDelivery" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WebhookDelivery" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WebhookDelivery";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WebhookDelivery";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WebhookDelivery"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WebhookDelivery"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WebhookDelivery" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ReportRun" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ReportRun" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ReportRun";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ReportRun";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ReportRun"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ReportRun"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ReportRun" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "OnboardingProgress" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "OnboardingProgress" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "OnboardingProgress";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "OnboardingProgress";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "OnboardingProgress"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "OnboardingProgress"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "OnboardingProgress" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "SupportTicket" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "SupportTicket" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "SupportTicket";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "SupportTicket";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "SupportTicket"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "SupportTicket"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportTicket" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "SupportTicketMessage" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "SupportTicketMessage" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "SupportTicketMessage";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "SupportTicketMessage";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "SupportTicketMessage"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "SupportTicketMessage"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportTicketMessage" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ChatChannel" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ChatChannel" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ChatChannel";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ChatChannel";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ChatChannel"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ChatChannel"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatChannel" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ChatChannelMember" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ChatChannelMember" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ChatChannelMember";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ChatChannelMember";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ChatChannelMember"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ChatChannelMember"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatChannelMember" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ChatMessage" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ChatMessage" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ChatMessage";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ChatMessage";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ChatMessage"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ChatMessage"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatMessage" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ChatMessageReaction" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ChatMessageReaction" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ChatMessageReaction";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ChatMessageReaction";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ChatMessageReaction"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ChatMessageReaction"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatMessageReaction" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ChatMessageAttachment" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ChatMessageAttachment" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ChatMessageAttachment";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ChatMessageAttachment";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ChatMessageAttachment"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ChatMessageAttachment"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatMessageAttachment" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "ChatMessageMention" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "ChatMessageMention" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "ChatMessageMention";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "ChatMessageMention";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "ChatMessageMention"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "ChatMessageMention"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatMessageMention" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppBusinessAccount" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppBusinessAccount" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppBusinessAccount";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppBusinessAccount";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppBusinessAccount"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppBusinessAccount"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppBusinessAccount" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppContact" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppContact" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppContact";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppContact";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppContact"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppContact"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppContact" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppUsageRecord" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppUsageRecord" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppUsageRecord";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppUsageRecord";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppUsageRecord"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppUsageRecord"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppUsageRecord" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppPhoneNumber" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppPhoneNumber" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppPhoneNumber";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppPhoneNumber";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppPhoneNumber"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppPhoneNumber"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppPhoneNumber" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppTemplate" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppTemplate" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppTemplate";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppTemplate";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppTemplate"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppTemplate"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppTemplate" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppContactConsent" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppContactConsent" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppContactConsent";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppContactConsent";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppContactConsent"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppContactConsent"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppContactConsent" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppConversation" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppConversation" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppConversation";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppConversation";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppConversation"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppConversation"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppConversation" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppMessage" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppMessage" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppMessage";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppMessage";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppMessage"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppMessage"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppMessage" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppMessageAttachment" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppMessageAttachment" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppMessageAttachment";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppMessageAttachment";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppMessageAttachment"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppMessageAttachment"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppMessageAttachment" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppScheduledMessage" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppScheduledMessage" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppScheduledMessage";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppScheduledMessage";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppScheduledMessage"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppScheduledMessage"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppScheduledMessage" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppCampaign" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppCampaign" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppCampaign";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppCampaign";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppCampaign"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppCampaign"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppCampaign" TO tenant_app_role, app_runtime, app_platform_role;


-- Enable Row Level Security (RLS)
ALTER TABLE "WhatsAppCampaignRecipient" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "WhatsAppCampaignRecipient" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "WhatsAppCampaignRecipient";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "WhatsAppCampaignRecipient";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "WhatsAppCampaignRecipient"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "WhatsAppCampaignRecipient"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);


GRANT SELECT, INSERT, UPDATE, DELETE ON "WhatsAppCampaignRecipient" TO tenant_app_role, app_runtime, app_platform_role;


GRANT USAGE ON SCHEMA public TO tenant_app_role, app_runtime, app_platform_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO tenant_app_role, app_runtime, app_platform_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO tenant_app_role, app_runtime, app_platform_role;


-- ==========================================================================
-- Remove obsolete fail-open RLS from PRIMARY_ONLY_TABLES (Subscription, SubscriptionEvent, Invoice)
-- ==========================================================================
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "Subscription";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "Subscription";
ALTER TABLE "Subscription" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "Subscription" DISABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "SubscriptionEvent";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "SubscriptionEvent";
ALTER TABLE "SubscriptionEvent" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "SubscriptionEvent" DISABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_policy" ON "Invoice";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "Invoice";
ALTER TABLE "Invoice" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "Invoice" DISABLE ROW LEVEL SECURITY;

-- ==========================================================================
-- Explicit app_platform_role privileges required for privacy hold/erasure coordination
-- ==========================================================================
GRANT SELECT, INSERT, UPDATE ON "TenantLegalHold" TO app_platform_role;
GRANT SELECT, UPDATE, DELETE ON "Session" TO app_platform_role;
GRANT SELECT, DELETE ON "PushSubscription", "NotificationPreference", "UserSsoIdentity" TO app_platform_role;
