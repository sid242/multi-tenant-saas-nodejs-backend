-- Additive compatibility: keep the legacy boolean writable during rolling deployments.
CREATE OR REPLACE FUNCTION sync_file_deleted_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."deletedAt" IS NOT NULL THEN NEW."isDeleted" := true;
    ELSIF NEW."isDeleted" THEN NEW."deletedAt" := CURRENT_TIMESTAMP;
    END IF;
  ELSIF NEW."deletedAt" IS DISTINCT FROM OLD."deletedAt" THEN
    NEW."isDeleted" := NEW."deletedAt" IS NOT NULL;
  ELSIF NEW."isDeleted" IS DISTINCT FROM OLD."isDeleted" THEN
    NEW."deletedAt" := CASE WHEN NEW."isDeleted" THEN CURRENT_TIMESTAMP ELSE NULL END;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER File_deleted_state_compat BEFORE INSERT OR UPDATE ON "File"
FOR EACH ROW EXECUTE FUNCTION sync_file_deleted_state();
--> statement-breakpoint
UPDATE "File" SET "deletedAt" = COALESCE("deletedAt", "updatedAt", "createdAt") WHERE "isDeleted" = true AND "deletedAt" IS NULL;
--> statement-breakpoint
UPDATE "File" SET "isDeleted" = true WHERE "deletedAt" IS NOT NULL AND "isDeleted" = false;
--> statement-breakpoint
INSERT INTO "AppModule" ("key", "name", "isSystem") VALUES ('files', 'File Storage & Media', true) ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "Permission" ("moduleId", "key", "code", "name", "scope", "resource", "action", "riskLevel")
SELECT m."id", 'files:' || v.action, 'files:' || v.action, v.name, 'TENANT', 'files', v.action, 'HIGH'
FROM "AppModule" m CROSS JOIN (VALUES ('create', 'Create Files'), ('update', 'Update Files'), ('share', 'Share Files')) v(action, name)
WHERE m."key" = 'files' ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- Existing writers retain create/update, but sharing requires a separate explicit grant.
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT rp."roleId", p."id" FROM "RolePermission" rp
JOIN "Permission" old ON old."id" = rp."permissionId" AND old."key" = 'files:write'
CROSS JOIN "Permission" p WHERE p."key" IN ('files:create', 'files:update') ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "AppRole" r CROSS JOIN "Permission" p
WHERE r."tenantId" IS NULL AND r."isSystem" = true AND r."scope" = 'TENANT' AND r."code" IN ('OWNER', 'ADMIN')
AND p."key" IN ('files:create', 'files:update', 'files:share') ON CONFLICT DO NOTHING;
