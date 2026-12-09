GRANT SELECT, INSERT, UPDATE, DELETE ON "PlatformTask", "PlatformTaskAssignee", "PlatformTaskComment", "PlatformTaskActivity"
  TO app_platform_role, app_runtime;
--> statement-breakpoint
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'Task',
    'TaskAssignee',
    'TaskComment',
    'TaskActivity',
    'TaskLabel',
    'TaskLabelAssignment',
    'TaskWatcher',
    'TaskAttachment',
    'TaskChecklistItem',
    'TaskReminder'
  ] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO tenant_app_role, app_runtime, app_platform_role', table_name);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = table_name AND policyname = 'tenant_isolation_policy'
    ) THEN
      EXECUTE format(
        'CREATE POLICY tenant_isolation_policy ON %I FOR ALL TO tenant_app_role, app_runtime USING ("tenantId" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
        table_name
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = table_name AND policyname = 'platform_bypass_policy'
    ) THEN
      EXECUTE format(
        'CREATE POLICY platform_bypass_policy ON %I FOR ALL TO app_platform_role USING (true) WITH CHECK (true)',
        table_name
      );
    END IF;
  END LOOP;
END $$;
