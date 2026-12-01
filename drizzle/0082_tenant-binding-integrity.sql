-- Safe legacy backfill: only missing ownership is inferred from its existing parent.
UPDATE "TenantMemberRole" b SET "tenantId" = m."tenantId" FROM "TenantMember" m WHERE b."memberId" = m."id" AND b."tenantId" IS NULL;
--> statement-breakpoint
CREATE FUNCTION public.enforce_tenant_binding_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  owner_tenant uuid;
  other_tenant uuid;
  group_scope text;
  role_scope text;
BEGIN
  IF TG_TABLE_NAME = 'TenantMemberRole' THEN
    SELECT "tenantId" INTO owner_tenant FROM "TenantMember" WHERE "id" = NEW."memberId" FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Member binding parent is unavailable' USING ERRCODE = '23503'; END IF;
    IF NEW."tenantId" IS NOT NULL AND NEW."tenantId" <> owner_tenant THEN RAISE EXCEPTION 'Member binding tenant mismatch' USING ERRCODE = '23514'; END IF;
    NEW."tenantId" := owner_tenant;
    SELECT "tenantId", "scope" INTO other_tenant, role_scope FROM "AppRole" WHERE "id" = NEW."roleId" FOR KEY SHARE;
    IF NOT FOUND OR role_scope <> 'TENANT' OR (other_tenant IS NOT NULL AND other_tenant <> owner_tenant) THEN RAISE EXCEPTION 'Role belongs to a different tenant or scope' USING ERRCODE = '23514'; END IF;
  ELSIF TG_TABLE_NAME = 'RolePolicy' THEN
    SELECT "tenantId" INTO owner_tenant FROM "AppRole" WHERE "id" = NEW."roleId" FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Role binding parent is unavailable' USING ERRCODE = '23503'; END IF;
    SELECT "tenantId" INTO other_tenant FROM "Policy" WHERE "id" = NEW."policyId" FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Policy binding parent is unavailable' USING ERRCODE = '23503'; END IF;
    NEW."tenantId" := COALESCE(NEW."tenantId", owner_tenant, other_tenant);
    IF (owner_tenant IS NOT NULL AND owner_tenant IS DISTINCT FROM NEW."tenantId") OR (other_tenant IS NOT NULL AND other_tenant IS DISTINCT FROM NEW."tenantId") THEN RAISE EXCEPTION 'Role policy tenant mismatch' USING ERRCODE = '23514'; END IF;
  ELSE
    SELECT "tenantId", "scope" INTO owner_tenant, group_scope FROM "UserGroup" WHERE "id" = NEW."groupId" FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Group binding parent is unavailable' USING ERRCODE = '23503'; END IF;
    IF (group_scope = 'TENANT' AND owner_tenant IS NULL) OR (group_scope = 'PLATFORM' AND owner_tenant IS NOT NULL) THEN RAISE EXCEPTION 'Group ownership is invalid' USING ERRCODE = '23514'; END IF;
    IF TG_TABLE_NAME = 'UserGroupRole' THEN
      SELECT "tenantId", "scope" INTO other_tenant, role_scope FROM "AppRole" WHERE "id" = NEW."roleId" FOR KEY SHARE;
      IF NOT FOUND OR group_scope <> 'TENANT' OR role_scope <> 'TENANT' OR (other_tenant IS NOT NULL AND other_tenant <> owner_tenant) THEN RAISE EXCEPTION 'Group role tenant or scope mismatch' USING ERRCODE = '23514'; END IF;
    ELSIF TG_TABLE_NAME = 'UserGroupPlatformRole' THEN
      IF group_scope <> 'PLATFORM' THEN RAISE EXCEPTION 'Platform roles require a platform group' USING ERRCODE = '23514'; END IF;
    ELSIF TG_TABLE_NAME = 'GroupPolicy' THEN
      SELECT "tenantId" INTO other_tenant FROM "Policy" WHERE "id" = NEW."policyId" FOR KEY SHARE;
      IF NOT FOUND OR (other_tenant IS NOT NULL AND other_tenant IS DISTINCT FROM owner_tenant) THEN RAISE EXCEPTION 'Group policy tenant mismatch' USING ERRCODE = '23514'; END IF;
      IF NEW."tenantId" IS NOT NULL AND NEW."tenantId" IS DISTINCT FROM owner_tenant THEN RAISE EXCEPTION 'Group policy binding tenant mismatch' USING ERRCODE = '23514'; END IF;
      NEW."tenantId" := owner_tenant;
    ELSIF TG_TABLE_NAME = 'UserGroupMember' THEN
      IF NEW."tenantId" IS NOT NULL AND NEW."tenantId" IS DISTINCT FROM owner_tenant THEN RAISE EXCEPTION 'Group membership tenant mismatch' USING ERRCODE = '23514'; END IF;
      NEW."tenantId" := owner_tenant;
      IF group_scope = 'PLATFORM' THEN
        IF NEW."staffId" IS NULL OR NEW."userId" IS NOT NULL THEN RAISE EXCEPTION 'Platform groups require a staff identity' USING ERRCODE = '23514'; END IF;
      ELSE
        IF NEW."userId" IS NULL OR NEW."staffId" IS NOT NULL THEN RAISE EXCEPTION 'Tenant groups require a tenant member identity' USING ERRCODE = '23514'; END IF;
        PERFORM 1 FROM "TenantMember" WHERE "tenantId" = owner_tenant AND "userId" = NEW."userId" FOR KEY SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Group user is not a member of this tenant' USING ERRCODE = '23514'; END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "TenantMemberRole_tenant_binding" BEFORE INSERT OR UPDATE ON "TenantMemberRole" FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_binding_integrity();
--> statement-breakpoint
CREATE TRIGGER "RolePolicy_tenant_binding" BEFORE INSERT OR UPDATE ON "RolePolicy" FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_binding_integrity();
--> statement-breakpoint
CREATE TRIGGER "GroupPolicy_tenant_binding" BEFORE INSERT OR UPDATE ON "GroupPolicy" FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_binding_integrity();
--> statement-breakpoint
CREATE TRIGGER "UserGroupRole_tenant_binding" BEFORE INSERT OR UPDATE ON "UserGroupRole" FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_binding_integrity();
--> statement-breakpoint
CREATE TRIGGER "UserGroupPlatformRole_tenant_binding" BEFORE INSERT OR UPDATE ON "UserGroupPlatformRole" FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_binding_integrity();
--> statement-breakpoint
CREATE TRIGGER "UserGroupMember_tenant_binding" BEFORE INSERT OR UPDATE ON "UserGroupMember" FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_binding_integrity();
--> statement-breakpoint
-- Validate existing bindings without changing populated ownership. Invalid legacy data aborts migration.
UPDATE "TenantMemberRole" SET "tenantId" = "tenantId";
--> statement-breakpoint
UPDATE "RolePolicy" SET "tenantId" = "tenantId";
--> statement-breakpoint
UPDATE "GroupPolicy" SET "tenantId" = "tenantId";
--> statement-breakpoint
UPDATE "UserGroupMember" SET "tenantId" = "tenantId";
--> statement-breakpoint
UPDATE "UserGroupRole" SET "roleId" = "roleId";
--> statement-breakpoint
UPDATE "UserGroupPlatformRole" SET "roleId" = "roleId";
--> statement-breakpoint
CREATE FUNCTION public.prevent_tenant_ownership_reassignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId" THEN RAISE EXCEPTION 'Existing tenant ownership cannot be reassigned' USING ERRCODE = '23514'; END IF;
  IF TG_TABLE_NAME IN ('AppRole', 'UserGroup') THEN
    IF NEW."scope" IS DISTINCT FROM OLD."scope" THEN RAISE EXCEPTION 'Existing access scope cannot be reassigned' USING ERRCODE = '23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "TenantMember_immutable_tenant" BEFORE UPDATE ON "TenantMember" FOR EACH ROW EXECUTE FUNCTION public.prevent_tenant_ownership_reassignment();
--> statement-breakpoint
CREATE TRIGGER "AppRole_immutable_tenant" BEFORE UPDATE ON "AppRole" FOR EACH ROW EXECUTE FUNCTION public.prevent_tenant_ownership_reassignment();
--> statement-breakpoint
CREATE TRIGGER "Policy_immutable_tenant" BEFORE UPDATE ON "Policy" FOR EACH ROW EXECUTE FUNCTION public.prevent_tenant_ownership_reassignment();
--> statement-breakpoint
CREATE TRIGGER "UserGroup_immutable_tenant" BEFORE UPDATE ON "UserGroup" FOR EACH ROW EXECUTE FUNCTION public.prevent_tenant_ownership_reassignment();
