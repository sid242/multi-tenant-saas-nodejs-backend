import { GEO_LEVEL } from '@/db/geo';
import { cache } from '@/lib/cache';
import { AppError } from '@/lib/errors';

import type { ListPlatformGeoQuery } from './geo.dto';
import * as geoRepo from './geo.repository';

const GEO_TTL_SECONDS = 86400; // 24 hours
const GEO_SEARCH_TTL_SECONDS = 120; // 2 minutes for >=3-char filtered queries
const GEO_SEARCH_LIMIT = 200;

export async function assertGeoReady(): Promise<void> {
  if (!(await geoRepo.isGeoReady())) {
    throw new AppError(
      503,
      'Geographic reference data is unavailable. Contact your platform administrator.',
      'GEO_UNAVAILABLE',
    );
  }
}

/** Retrieves countries. */
export async function getCountries() {
  return cache.wrap('geo:countries', GEO_TTL_SECONDS, async () => {
    return geoRepo.listCountries();
  });
}

/** Retrieves states. */
export async function getStates() {
  return cache.wrap('geo:states', GEO_TTL_SECONDS, async () => {
    return geoRepo.listStates();
  });
}

/**
 * Retrieves children.
 */
export async function getChildren(parentId: number, levelId: number, q?: string) {
  const normalizedQ = q?.trim().toLowerCase() ?? '';
  if (!normalizedQ) {
    const cacheKey = `geo:children:${parentId}:${levelId}`;
    return cache.wrap(cacheKey, GEO_TTL_SECONDS, async () => {
      return geoRepo.listChildren(parentId, levelId);
    });
  }

  // Avoid Redis key proliferation on 1-2 char queries; short TTL for >=3 char searches
  if (normalizedQ.length < 3) {
    return geoRepo.listChildren(parentId, levelId, normalizedQ, GEO_SEARCH_LIMIT);
  }

  const cacheKey = `geo:children:${parentId}:${levelId}:${normalizedQ}`;
  return cache.wrap(cacheKey, GEO_SEARCH_TTL_SECONDS, async () => {
    return geoRepo.listChildren(parentId, levelId, normalizedQ, GEO_SEARCH_LIMIT);
  });
}

/**
 * Retrieves pin details.
 */
export async function getPinDetails(pin: string) {
  const cacheKey = `geo:pin:${pin}`;
  return cache.wrap(cacheKey, GEO_TTL_SECONDS, async () => {
    const area = await geoRepo.findByPinCode(pin);
    if (!area) {
      throw AppError.notFound(`PIN code ${pin} not found`);
    }

    const chain = await geoRepo.ancestorChainOf(area.id);
    const state = chain?.find((item) => item?.levelId === GEO_LEVEL.STATE) ?? null;
    const district = chain?.find((item) => item?.levelId === GEO_LEVEL.DISTRICT) ?? null;
    const subdistrict = chain?.find((item) => item?.levelId === GEO_LEVEL.SUBDISTRICT) ?? null;

    return {
      pin,
      area: {
        id: area.id,
        name: area.name,
        code: area.sourceCode,
      },
      state: state ? { id: state.id, name: state.name, code: state.code } : null,
      district: district ? { id: district.id, name: district.name, code: district.code } : null,
      subdistrict: subdistrict
        ? { id: subdistrict.id, name: subdistrict.name, code: subdistrict.code }
        : null,
      chain: chain ?? [],
    };
  });
}

/**
 * Handles lookup coordinates.
 */
export async function lookupCoordinates(lat: number, lng: number) {
  // Round to ~11 meters for cache locality
  const cacheKey = `geo:lookup:${lat.toFixed(4)}:${lng.toFixed(4)}`;
  return cache.wrap(cacheKey, GEO_TTL_SECONDS, async () => {
    return geoRepo.lookupPoint(lat, lng);
  });
}

/** Lists geo entities with pagination and filters for platform operators. */
export async function listPlatformGeoEntities(query: ListPlatformGeoQuery) {
  return geoRepo.listPlatformGeoEntities(query);
}

/** Lists distinct geo data sources. */
export async function getGeoSources() {
  return cache.wrap('geo:sources', GEO_TTL_SECONDS, async () => {
    return geoRepo.listGeoSources();
  });
}
