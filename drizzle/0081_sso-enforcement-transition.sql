-- Preserve the enforcement epoch across unrelated configuration changes and old replicas.
UPDATE "tenant_sso_configs" SET "enforced_at" = "updated_at" WHERE "enforce_sso" = true AND "enforced_at" IS NULL;
--> statement-breakpoint
CREATE FUNCTION public.preserve_sso_enforcement_epoch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.enforce_sso THEN
    IF TG_OP = 'INSERT' THEN NEW.enforced_at := clock_timestamp();
    ELSIF NOT OLD.enforce_sso THEN NEW.enforced_at := clock_timestamp();
    ELSE NEW.enforced_at := COALESCE(OLD.enforced_at, OLD.updated_at);
    END IF;
  ELSE NEW.enforced_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "tenant_sso_configs_enforcement_epoch" BEFORE INSERT OR UPDATE ON "tenant_sso_configs"
FOR EACH ROW EXECUTE FUNCTION public.preserve_sso_enforcement_epoch();
