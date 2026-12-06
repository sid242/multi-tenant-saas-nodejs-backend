import { PBAC_REGISTRY } from '@/modules/access/pbac/registry/pbac.registry';

import { SYSTEM_MODULE_DEFINITIONS } from './modules.registry';

/**
 * Single authoritative catalogue of RBAC permission keys and PBAC resource names
 * derived from SYSTEM_MODULE_DEFINITIONS and PBAC_REGISTRY.
 */
export const ALL_PERMISSION_KEYS: readonly string[] = Object.freeze(
  Array.from(
    new Set(SYSTEM_MODULE_DEFINITIONS.flatMap((mod) => mod.permissions.map((perm) => perm.key))),
  ),
);

export const ALL_RESOURCE_KEYS: readonly string[] = Object.freeze(
  Array.from(
    new Set([
      ...PBAC_REGISTRY.resources.map((resource) => resource.resource),
      ...ALL_PERMISSION_KEYS.map((key) => key.split(':')[0]).filter((r): r is string => Boolean(r)),
    ]),
  ),
);

export const ACCESS_CATALOGUE = Object.freeze({
  modules: SYSTEM_MODULE_DEFINITIONS,
  permissions: ALL_PERMISSION_KEYS,
  resources: ALL_RESOURCE_KEYS,
  pbacResources: PBAC_REGISTRY.resources,
});

/** Checks whether a permission key exists in the unified access catalogue. */
export function isKnownPermissionKey(permissionKey: string): boolean {
  return ALL_PERMISSION_KEYS.includes(permissionKey);
}

/** Checks whether a resource name exists in the unified access catalogue. */
export function isKnownResourceKey(resourceKey: string): boolean {
  return ALL_RESOURCE_KEYS.includes(resourceKey);
}
