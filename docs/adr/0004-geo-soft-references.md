# ADR 0004: Soft Geo References Across Dedicated Tenant Databases

- **Status**: Accepted
- **Context**: `geo.geo_entities` lives in the primary database, while dedicated enterprise tenants use separate PostgreSQL databases. Foreign keys cannot span databases.
- **Decision**: Tenant tables (`MemberDataScope`, `TenantGeoAccess`, `Lead`, etc.) store `geoLevel` / `geoEntityId` / `*GeoId` as `smallint`/`bigint` soft references without cross-database FKs. `buildActorContext` expands `MemberDataScope(GEO)` descendants from primary `geo.geo_entities` into `actor.geoIds` so runtime PBAC SQL queries remain plain local `IN (...)` predicates.
- **Consequences**: Identical query behavior in shared and dedicated tenant databases with zero cross-DB joins.
