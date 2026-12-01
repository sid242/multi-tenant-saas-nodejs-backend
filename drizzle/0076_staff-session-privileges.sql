-- Primary identity records must never inherit tenant-role default privileges.
REVOKE ALL ON TABLE "StaffSession", "StaffPasswordReset" FROM PUBLIC, tenant_app_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StaffSession", "StaffPasswordReset" TO app_runtime, app_platform_role;
