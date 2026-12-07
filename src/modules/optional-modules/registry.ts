import { env } from '@/config/env';
import { leadsModuleDefinition } from '@/modules/leads/leads.permissions';

export const optionalModules = {
  leads: {
    catalog: leadsModuleDefinition,
    mountPath: '/leads',
    searchPage: {
      id: 'page-leads',
      title: 'CRM Leads',
      subtitle: 'Manage prospective deals',
      category: 'Pages',
      href: '/leads',
    },
    entitlement: 'modules.leads',
    rolloutFlag: 'module.leads.available',
  },
} as const;

export type OptionalModuleKey = keyof typeof optionalModules;
export const optionalModuleKeys = Object.keys(optionalModules) as OptionalModuleKey[];

const installedModules = new Set(env.FOUNDATION_MODULES.split(',').map((key) => key.trim()));
for (const key of installedModules) {
  if (key && !Object.hasOwn(optionalModules, key)) {
    throw new Error(`Unknown optional business module: ${key}`);
  }
}

/**
 * Checks whether module installed.
 */
export function isModuleInstalled(key: OptionalModuleKey): boolean {
  return installedModules.has(key);
}
