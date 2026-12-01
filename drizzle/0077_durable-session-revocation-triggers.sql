-- Apply revocation even when an older application replica changes credentials/status.
CREATE FUNCTION "revokeUserSessionsOnSecurityChange"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."passwordHash" IS DISTINCT FROM NEW."passwordHash"
     OR OLD."status" IS DISTINCT FROM NEW."status"
     OR OLD."deletedAt" IS DISTINCT FROM NEW."deletedAt" THEN
    NEW."tokenVersion" := GREATEST(COALESCE(NEW."tokenVersion", 0), COALESCE(OLD."tokenVersion", 0) + 1);
    UPDATE "Session" SET "isRevoked" = true WHERE "userId" = OLD."id" AND "isRevoked" = false;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "User_security_session_revocation" BEFORE UPDATE OF "passwordHash", "status", "deletedAt" ON "User"
FOR EACH ROW EXECUTE FUNCTION "revokeUserSessionsOnSecurityChange"();
--> statement-breakpoint
CREATE FUNCTION "revokeStaffSessionsOnSecurityChange"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."passwordHash" IS DISTINCT FROM NEW."passwordHash"
     OR OLD."status" IS DISTINCT FROM NEW."status"
     OR OLD."twoFactorSecret" IS DISTINCT FROM NEW."twoFactorSecret"
     OR OLD."twoFactorEnabledAt" IS DISTINCT FROM NEW."twoFactorEnabledAt"
     OR OLD."passwordResetRequiredAt" IS DISTINCT FROM NEW."passwordResetRequiredAt" THEN
    UPDATE "StaffSession" SET "revokedAt" = now() WHERE "staffId" = OLD."id" AND "revokedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "PlatformStaff_security_session_revocation" AFTER UPDATE OF "passwordHash", "status", "twoFactorSecret", "twoFactorEnabledAt", "passwordResetRequiredAt" ON "PlatformStaff"
FOR EACH ROW EXECUTE FUNCTION "revokeStaffSessionsOnSecurityChange"();
