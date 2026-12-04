ALTER TABLE "ActivityFeed" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "ActivityFeed" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "ActivityFeed" ADD CONSTRAINT "ActivityFeed_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ActivityFeed" ADD CONSTRAINT "ActivityFeed_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ActivityFeed_tenant_department_idx" ON "ActivityFeed" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "ActivityFeed_tenant_shift_idx" ON "ActivityFeed" USING btree ("tenantId","shiftId");
--> statement-breakpoint
-- Reading usage must not authorize modifying entitlement counters.
INSERT INTO "AppModule" ("key", "name", "isSystem") VALUES ('analytics', 'Analytics, Usage & Reports', true) ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "Permission" ("moduleId", "key", "code", "name", "scope", "resource", "action", "riskLevel")
SELECT m."id", 'usage:create', 'usage:create', 'Record Metered Usage', 'TENANT', 'usage', 'create', 'HIGH'
FROM "AppModule" m WHERE m."key" = 'analytics' ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "AppRole" r CROSS JOIN "Permission" p
WHERE r."tenantId" IS NULL AND r."isSystem" = true AND r."scope" = 'TENANT' AND r."code" IN ('OWNER', 'ADMIN')
AND p."key" = 'usage:create' ON CONFLICT DO NOTHING;
