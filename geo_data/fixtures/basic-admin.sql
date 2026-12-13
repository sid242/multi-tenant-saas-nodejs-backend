-- Bounded plain-PostgreSQL fixture for disposable local test databases only.
CREATE SCHEMA IF NOT EXISTS geo;
CREATE TABLE IF NOT EXISTS geo.geo_entities (
  id bigint PRIMARY KEY,
  level_id smallint NOT NULL,
  parent_id bigint,
  name text NOT NULL,
  local_name text,
  source text NOT NULL,
  source_code text,
  is_active boolean NOT NULL DEFAULT true
);
INSERT INTO geo.geo_entities (id, level_id, parent_id, name, source, source_code, is_active)
VALUES
  (9000001, 1, NULL, 'Fixture Country', 'test-fixture', 'FX', true),
  (9000002, 2, 9000001, 'Fixture State', 'test-fixture', 'FX-ST', true),
  (9000003, 3, 9000002, 'Fixture District', 'test-fixture', 'FX-DT', true)
ON CONFLICT (id) DO NOTHING;
GRANT USAGE ON SCHEMA geo TO tenant_app_role, app_runtime, app_platform_role;
GRANT SELECT ON geo.geo_entities TO tenant_app_role, app_runtime, app_platform_role;
