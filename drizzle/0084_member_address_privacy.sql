INSERT INTO "AppModule" ("key", "name", "isSystem") VALUES ('addresses', 'Addresses & Locations', true) ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "Permission" ("moduleId", "key", "code", "name", "scope", "resource", "action", "riskLevel")
SELECT m."id", 'member-addresses:' || v.action, 'member-addresses:' || v.action, v.name, 'TENANT', 'member-addresses', v.action, 'HIGH'
FROM "AppModule" m CROSS JOIN (VALUES ('read', 'View Member Private Addresses'), ('update', 'Manage Member Private Addresses')) AS v(action, name)
WHERE m."key" = 'addresses' ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "AppRole" r CROSS JOIN "Permission" p
WHERE r."tenantId" IS NULL AND r."isSystem" = true AND r."scope" = 'TENANT' AND r."code" IN ('OWNER', 'ADMIN')
AND p."key" IN ('member-addresses:read', 'member-addresses:update') ON CONFLICT DO NOTHING;
