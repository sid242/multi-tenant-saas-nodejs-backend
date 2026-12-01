-- Approval records are control-plane data, never accessible through a tenant SQL role.
REVOKE ALL ON TABLE "SupportAccessApproval" FROM PUBLIC, tenant_app_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "SupportAccessApproval" TO app_runtime, app_platform_role;
--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_bounds_check"
CHECK ("kind" IN ('STAFF', 'TENANT_CONSENT') AND "durationMinutes" BETWEEN 5 AND 120 AND length(trim("reason")) BETWEEN 5 AND 500 AND "expiresAt" > "createdAt");
--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_approver_check"
CHECK (("approvedAt" IS NULL AND "approvedByStaffId" IS NULL AND "approvedByMemberId" IS NULL) OR
("approvedAt" IS NOT NULL AND (("kind" = 'STAFF' AND "approvedByStaffId" IS NOT NULL AND "approvedByMemberId" IS NULL AND "approvedByStaffId" <> "requestedByStaffId") OR
("kind" = 'TENANT_CONSENT' AND "approvedByMemberId" IS NOT NULL AND "approvedByStaffId" IS NULL))));
--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_consumption_check"
CHECK ("consumedAt" IS NULL OR "approvedAt" IS NOT NULL);
--> statement-breakpoint
INSERT INTO "PlatformPermission" ("key", "name", "description", "resource", "action")
VALUES ('tenant_support:approve', 'Approve Tenant Support Access', 'Approve another operator support request', 'tenant_support', 'approve') ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "PlatformRolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "PlatformRole" r CROSS JOIN "PlatformPermission" p
WHERE r."key" = 'SUPER_ADMIN' AND p."key" = 'tenant_support:approve' ON CONFLICT DO NOTHING;
