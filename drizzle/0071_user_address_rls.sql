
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
