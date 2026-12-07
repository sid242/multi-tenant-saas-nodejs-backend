import { isValidAction, PBAC_REGISTRY } from '@/modules/access/pbac/registry/pbac.registry';

export interface PermissionPolicyTarget {
  resource: string;
  action: string;
}

/** Permissions can protect several operations. Require an explicit choice when they differ. */
export function permissionPolicyTargets(permission: string): PermissionPolicyTarget[] {
  const parts = permission.split(':');
  const domain = parts[0];
  const action = parts.at(-1);
  if (domain === 'whatsapp') {
    const resourceByDomain: Record<string, string> = {
      account: 'whatsapp-accounts',
      'phone-number': 'whatsapp-accounts',
      template: 'whatsapp-templates',
      message: 'whatsapp-conversations',
      conversation: 'whatsapp-conversations',
      contact: 'whatsapp-contacts',
      campaign: 'whatsapp-campaigns',
      usage: 'whatsapp-usage',
    };
    const resource = resourceByDomain[parts[1] ?? ''];
    if (!resource || !action) return [];
    const aliases: Record<string, string[]> = {
      manage: ['manage', 'create', 'update', 'delete', 'update-consent'],
      write: ['create', 'update'],
      send: ['reply'],
    };
    return (aliases[action] ?? [action])
      .filter((verb) => isValidAction(resource, verb))
      .map((verb) => ({ resource, action: verb }));
  }
  if (!domain || !action) return [];
  const aliases: Record<string, string[]> = {
    departments: ['org'],
    shifts: ['org'],
    'member-scopes': ['org'],
    hierarchy: ['org'],
    'member-addresses': ['addresses'],
    api_keys: ['api-keys'],
    webhooks: ['webhooks'],
    support: ['support-tickets'],
  };
  if (permission === 'roles:assign') return [{ resource: 'members', action: 'update' }];
  if (permission === 'members:invite')
    return [
      { resource: 'members', action: 'create' },
      { resource: 'invitations', action: 'create' },
    ];
  if (permission === 'support:create')
    return [
      { resource: 'support-tickets', action: 'create' },
      { resource: 'support-tickets', action: 'update' },
    ];
  if (permission === 'reports:run') return [{ resource: 'reports', action: 'export' }];
  const resources = aliases[domain] ?? [domain];
  if (domain === 'roles' && ['read', 'update', 'delete'].includes(action))
    resources.push('policies');
  const targets: PermissionPolicyTarget[] = [];
  for (const resource of resources) {
    const actions =
      ['write', 'manage'].includes(action) && !['chat', 'billing'].includes(domain)
        ? (PBAC_REGISTRY.resources
            .find((entry) => entry.resource === resource)
            ?.actions.filter((verb) => verb !== '*' && verb !== 'read') ?? [])
        : [action];
    if (permission === 'roles:update' && resource === 'policies') actions.push('create');
    for (const verb of actions)
      if (isValidAction(resource, verb)) targets.push({ resource, action: verb });
  }
  return targets;
}
