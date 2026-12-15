import { sql } from 'drizzle-orm';

import { db } from '@/config/db';
import { logger } from '@/config/logger';

export interface GeoExpansionSeed {
  geoLevel?: number;
  geoEntityId: number;
  includeChildren: boolean;
}

/**
 * Expands geo scope seeds to their descendant entity IDs and levels via `geo.geo_entities`.
 * Gracefully falls back to explicit seeds if the `geo` schema is absent in isolated test DBs.
 */
export async function expandGeoDescendants(
  seeds: GeoExpansionSeed[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (seeds.length === 0) return result;

  for (const s of seeds) {
    result.set(String(s.geoEntityId), s.geoLevel ?? 0);
  }

  const expandIds = seeds.filter((s) => s.includeChildren).map((s) => s.geoEntityId);
  if (expandIds.length === 0) return result;

  try {
    const idList = sql.join(
      expandIds.map((id) => sql`${id}::bigint`),
      sql`, `,
    );
    const rows = await db.execute(sql`
      WITH RECURSIVE tree AS (
        SELECT id, level_id FROM geo.geo_entities WHERE id IN (${idList})
        UNION ALL
        SELECT e.id, e.level_id FROM geo.geo_entities e JOIN tree t ON e.parent_id = t.id
      )
      SELECT id::text AS id, level_id::int AS "levelId" FROM tree
    `);
    for (const row of rows) {
      const r = row as { id?: string; levelId?: number };
      if (r.id) {
        result.set(r.id, r.levelId ?? result.get(r.id) ?? 0);
      }
    }
  } catch (err) {
    // Dedicated/test DBs without geo schema or seeded rows gracefully keep explicit IDs
    logger.debug({ err }, 'Geo descendant expansion skipped; using explicit geo IDs');
  }

  return result;
}

/**
 * Expands department IDs across active tenant departments when `includeChildren` is true.
 */
export function expandDepartmentIds(
  activeDepartments: Array<{ id: string; parentId: string | null }>,
  seeds: Array<{ departmentId: string; includeChildren: boolean }>,
): Set<string> {
  const activeIds = new Set(activeDepartments.map((d) => d.id));
  const childrenByParent = new Map<string, string[]>();
  for (const d of activeDepartments) {
    if (d.parentId && activeIds.has(d.parentId)) {
      const list = childrenByParent.get(d.parentId) ?? [];
      list.push(d.id);
      childrenByParent.set(d.parentId, list);
    }
  }

  const resolved = new Set<string>();
  const queue: string[] = [];
  const expanded = new Set<string>();

  const enqueue = (id: string, includeChildren: boolean) => {
    if (!activeIds.has(id)) return;
    resolved.add(id);
    if (includeChildren && !expanded.has(id)) {
      expanded.add(id);
      queue.push(id);
    }
  };

  for (const s of seeds) {
    enqueue(s.departmentId, s.includeChildren);
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const childId of childrenByParent.get(current) ?? []) {
      enqueue(childId, true);
    }
  }

  return resolved;
}
