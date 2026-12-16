import { and, asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { db } from '@/config/db';
import { GEO_LEVEL, geoEntities } from '@/db/geo';
import { AppError } from '@/lib/errors';

import type { ListPlatformGeoQuery } from './geo.dto';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

/** Optional reference data is installed separately from the application schema. */
export async function isGeoReady(): Promise<boolean> {
  const columns = await db.execute<{ ready: boolean }>(sql`
    SELECT count(*) = 8 AS ready FROM information_schema.columns
    WHERE table_schema = 'geo' AND table_name = 'geo_entities'
      AND column_name IN ('id', 'level_id', 'parent_id', 'name', 'local_name', 'source', 'source_code', 'is_active')
  `);
  if (!columns[0]?.ready) return false;
  const rows = await db
    .select({ id: geoEntities.id })
    .from(geoEntities)
    .where(and(eq(geoEntities.levelId, GEO_LEVEL.COUNTRY), eq(geoEntities.isActive, true)))
    .limit(1);
  return rows.length > 0;
}

export interface GeoItem {
  id: number;
  name: string;
  code?: string | null;
  levelId?: number;
}

/** Lists countries. */
export async function listCountries(): Promise<GeoItem[]> {
  const rows = await db
    .select({
      id: geoEntities.id,
      name: geoEntities.name,
      code: geoEntities.sourceCode,
      levelId: geoEntities.levelId,
    })
    .from(geoEntities)
    .where(and(eq(geoEntities.levelId, GEO_LEVEL.COUNTRY), eq(geoEntities.isActive, true)))
    .orderBy(asc(geoEntities.name));

  return (
    rows?.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      levelId: r.levelId,
    })) ?? []
  );
}

/** Lists states. */
export async function listStates(): Promise<GeoItem[]> {
  const rows = await db
    .select({
      id: geoEntities.id,
      name: geoEntities.name,
      code: geoEntities.sourceCode,
      levelId: geoEntities.levelId,
    })
    .from(geoEntities)
    .where(and(eq(geoEntities.levelId, GEO_LEVEL.STATE), eq(geoEntities.isActive, true)))
    .orderBy(asc(geoEntities.name));

  return (
    rows?.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      levelId: r.levelId,
    })) ?? []
  );
}

/**
 * Lists children.
 */
export async function listChildren(
  parentId: number,
  levelId: number,
  q?: string,
  limit = 2000,
): Promise<GeoItem[]> {
  const rows = await db
    .select({
      id: geoEntities.id,
      name: geoEntities.name,
      code: geoEntities.sourceCode,
      levelId: geoEntities.levelId,
    })
    .from(geoEntities)
    .where(
      and(
        eq(geoEntities.parentId, parentId),
        eq(geoEntities.levelId, levelId),
        eq(geoEntities.isActive, true),
        q ? ilike(geoEntities.name, `${escapeLike(q)}%`) : undefined,
      ),
    )
    .orderBy(asc(geoEntities.name))
    .limit(limit);

  return (
    rows?.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      levelId: r.levelId,
    })) ?? []
  );
}

/**
 * Finds by ids.
 */
export async function findByIds(ids: number[]) {
  if (!ids?.length) return [];
  const rows = await db
    .select()
    .from(geoEntities)
    .where(and(inArray(geoEntities.id, ids), eq(geoEntities.isActive, true)));
  return rows ?? [];
}

/**
 * Resolves display names for a batch of Geo entity IDs.
 */
export async function getGeoNameMap(
  ids: Array<number | null | undefined>,
): Promise<Map<number, string>> {
  const uniqueIds = Array.from(
    new Set(
      ids.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0),
    ),
  );
  const map = new Map<number, string>();
  if (uniqueIds.length === 0) return map;
  const rows = await findByIds(uniqueIds).catch(() => []);
  for (const row of rows) map.set(row.id, row.name);
  return map;
}

/**
 * Validates optional Geo hierarchy IDs against geo.geo_entities (when reference data is present).
 */
export async function validateGeoHierarchy(geo: {
  countryGeoId?: number | null;
  stateGeoId?: number | null;
  districtGeoId?: number | null;
  localityGeoId?: number | null;
}): Promise<void> {
  const requestedIds = [
    geo.countryGeoId,
    geo.stateGeoId,
    geo.districtGeoId,
    geo.localityGeoId,
  ].filter((id): id is number => typeof id === 'number' && id > 0);
  if (requestedIds.length === 0) return;
  if (!(await isGeoReady().catch(() => false))) return;

  const entities = await findByIds(requestedIds);
  const byId = new Map(entities.map((e) => [e.id, e]));

  if (geo.countryGeoId) {
    const country = byId.get(geo.countryGeoId);
    if (!country || country.levelId !== GEO_LEVEL.COUNTRY) {
      throw AppError.badRequest('Invalid country selection');
    }
  }
  if (geo.stateGeoId) {
    const state = byId.get(geo.stateGeoId);
    if (!state || state.levelId !== GEO_LEVEL.STATE) {
      throw AppError.badRequest('Invalid state selection');
    }
    if (geo.countryGeoId && state.parentId !== geo.countryGeoId) {
      throw AppError.badRequest('Selected state does not belong to selected country');
    }
  }
  if (geo.districtGeoId) {
    const district = byId.get(geo.districtGeoId);
    if (!district || district.levelId !== GEO_LEVEL.DISTRICT) {
      throw AppError.badRequest('Invalid district selection');
    }
    if (geo.stateGeoId && district.parentId !== geo.stateGeoId) {
      throw AppError.badRequest('Selected district does not belong to selected state');
    }
  }
  if (geo.localityGeoId) {
    const locality = byId.get(geo.localityGeoId);
    if (
      !locality ||
      ![GEO_LEVEL.CITY, GEO_LEVEL.VILLAGE, GEO_LEVEL.SUBDISTRICT, GEO_LEVEL.AREA].includes(
        locality.levelId as 4 | 5 | 6 | 7,
      )
    ) {
      throw AppError.badRequest('Invalid locality selection');
    }
  }
}

/**
 * Finds by pin code.
 */
export async function findByPinCode(pin: string) {
  const rows = await db
    .select()
    .from(geoEntities)
    .where(
      and(
        eq(geoEntities.levelId, GEO_LEVEL.AREA),
        or(eq(geoEntities.sourceCode, pin), eq(geoEntities.name, pin)),
        eq(geoEntities.isActive, true),
      ),
    )
    .limit(1);

  return rows?.[0] ?? null;
}

interface RawGeoRow {
  id?: number | string | null;
  parent_id?: number | string | null;
  level_id?: number | string | null;
  name?: string | null;
  code?: string | null;
  level?: string | null;
}

function extractRows(result: unknown): RawGeoRow[] {
  if (Array.isArray(result)) return result as RawGeoRow[];
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    return Array.isArray(rows) ? (rows as RawGeoRow[]) : [];
  }
  return [];
}

/**
 * Handles state id of.
 */
export async function stateIdOf(entityId: number): Promise<number | null> {
  const result = await db.execute(sql`
    WITH RECURSIVE up AS (
      SELECT id, parent_id, level_id FROM geo.geo_entities WHERE id = ${entityId}
      UNION ALL
      SELECT e.id, e.parent_id, e.level_id FROM geo.geo_entities e JOIN up ON e.id = up.parent_id
    )
    SELECT id FROM up WHERE level_id = 2 LIMIT 1`);

  const list = extractRows(result);
  const first = list[0];
  return first?.id ? Number(first.id) : null;
}

/**
 * Handles ancestor chain of.
 */
export async function ancestorChainOf(
  entityId: number,
): Promise<
  { id: number; parentId: number | null; levelId: number; name: string; code: string | null }[]
> {
  const result = await db.execute(sql`
    WITH RECURSIVE up AS (
      SELECT id, parent_id, level_id, name, source_code FROM geo.geo_entities WHERE id = ${entityId}
      UNION ALL
      SELECT e.id, e.parent_id, e.level_id, e.name, e.source_code FROM geo.geo_entities e JOIN up ON e.id = up.parent_id
    )
    SELECT id, parent_id, level_id, name, source_code AS code FROM up ORDER BY level_id ASC`);

  const list = extractRows(result);
  return list.map((item) => ({
    id: Number(item.id),
    parentId: item.parent_id ? Number(item.parent_id) : null,
    levelId: Number(item.level_id),
    name: String(item.name ?? ''),
    code: item.code ? String(item.code) : null,
  }));
}

/**
 * Handles lookup point.
 */
export async function lookupPoint(
  lat: number,
  lng: number,
): Promise<
  {
    level: string | null | undefined;
    id: number | null;
    name: string | null | undefined;
    code: string | null | undefined;
  }[]
> {
  try {
    const result = await db.execute(
      sql`SELECT level, entity_id AS id, name, source_code AS code FROM geo.geo_lookup(CAST(${lat} AS double precision), CAST(${lng} AS double precision))`,
    );
    const list = extractRows(result);
    return list.map((item) => ({
      level: item.level,
      id: item.id ? Number(item.id) : null,
      name: item.name,
      code: item.code,
    }));
  } catch (err: unknown) {
    const code =
      (err as { code?: string; cause?: { code?: string } } | null)?.code ??
      (err as { cause?: { code?: string } } | null)?.cause?.code;
    // PostGIS geo.geo_lookup is optional; in plain PostgreSQL environments return [] gracefully.
    if (code === '42883' || code === '42P01') {
      return [];
    }
    throw err;
  }
}

export const geoRepo = {
  listStates,
  listChildren,
  findByIds,
  findByPinCode,
  stateIdOf,
  ancestorChainOf,
  lookupPoint,
};

export interface PlatformGeoEntityItem {
  id: number;
  levelId: number;
  parentId: number | null;
  parentName: string | null;
  name: string;
  localName: string | null;
  source: string;
  sourceCode: string | null;
  isActive: boolean;
}

export interface PlatformGeoListResult {
  items: PlatformGeoEntityItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Lists geo entities with pagination and filters for platform operators. */
export async function listPlatformGeoEntities(
  query: ListPlatformGeoQuery,
): Promise<PlatformGeoListResult> {
  const { q, levelId, parentId, source, isActive, page, limit } = query;
  const parentEntity = alias(geoEntities, 'parent_geo');

  const trimmedQ = q?.trim();
  const escapedQ = trimmedQ ? `%${escapeLike(trimmedQ)}%` : null;

  const conditions = [
    levelId !== undefined ? eq(geoEntities.levelId, levelId) : undefined,
    parentId !== undefined
      ? sql`${geoEntities.id} IN (
          WITH RECURSIVE descendants AS (
            SELECT id FROM geo.geo_entities WHERE parent_id = ${parentId}
            UNION ALL
            SELECT e.id FROM geo.geo_entities e
            INNER JOIN descendants d ON e.parent_id = d.id
          )
          SELECT id FROM descendants
        )`
      : undefined,
    source ? eq(geoEntities.source, source) : undefined,
    isActive !== undefined ? eq(geoEntities.isActive, isActive) : undefined,
    escapedQ
      ? or(
          ilike(geoEntities.name, escapedQ),
          ilike(geoEntities.localName, escapedQ),
          ilike(geoEntities.sourceCode, escapedQ),
        )
      : undefined,
  ];

  const whereClause = and(...conditions);
  const offset = (page - 1) * limit;

  const [countResult, rows] = await Promise.all([
    db.select({ total: count() }).from(geoEntities).where(whereClause),
    db
      .select({
        id: geoEntities.id,
        levelId: geoEntities.levelId,
        parentId: geoEntities.parentId,
        parentName: parentEntity.name,
        name: geoEntities.name,
        localName: geoEntities.localName,
        source: geoEntities.source,
        sourceCode: geoEntities.sourceCode,
        isActive: geoEntities.isActive,
      })
      .from(geoEntities)
      .leftJoin(parentEntity, eq(geoEntities.parentId, parentEntity.id))
      .where(whereClause)
      .orderBy(asc(geoEntities.levelId), asc(geoEntities.name))
      .limit(limit)
      .offset(offset),
  ]);

  const total = Number(countResult[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    items: rows.map((r) => ({
      id: r.id,
      levelId: r.levelId,
      parentId: r.parentId ?? null,
      parentName: r.parentName ?? null,
      name: r.name,
      localName: r.localName ?? null,
      source: r.source,
      sourceCode: r.sourceCode ?? null,
      isActive: r.isActive,
    })),
    total,
    page,
    limit,
    totalPages,
  };
}

/** Lists distinct geo data sources. */
export async function listGeoSources(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ source: geoEntities.source })
    .from(geoEntities)
    .orderBy(asc(geoEntities.source));

  return rows.map((r) => r.source).filter(Boolean);
}
