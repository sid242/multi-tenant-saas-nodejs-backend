import { and, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/config/db';
import {
  appModules,
  permissions,
  rolePermissions,
  roles,
  tenantModules,
  tenants,
  userGroupMembers,
  userGroupRoles,
  userGroups,
  users,
} from '@/db/schema/index';
import { tenantDb } from '@/db/tenancy/context';
import { authorizationCacheKey, invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { cache } from '@/lib/cache';
import { AppError } from '@/lib/errors';
import { permissionPolicyTargets } from '@/modules/access/explain/permission-policy-targets';
import { buildActorContextForMember } from '@/modules/access/pbac/context/actor-context.service';
import { loadPolicyTarget } from '@/modules/access/pbac/context/policy-target';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import {
  arePolicyConditionsValid,
  isValidAction,
} from '@/modules/access/pbac/registry/pbac.registry';
import * as auditRepo from '@/modules/audit/audit.repository';
import { isModuleAvailable } from '@/modules/optional-modules/availability';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';

import { SYSTEM_MODULE_DEFINITIONS } from './modules.registry';
import * as dto from './rbac.dto';
import {
  rbacRepo,
  type AppModule,
  type EffectivePermissionsResult,
  type ListRolesResult,
  type ModuleWithPermissions,
  type Permission,
  type RoleWithCountsAndPermissions,
} from './rbac.repository';

export const SYSTEM_PERMISSIONS = SYSTEM_MODULE_DEFINITIONS.flatMap((m) =>
  m.permissions.map((p) => ({
    key: p.key,
    name: p.name,
    action: p.action,
    description: p.description,
    category: m.name,
  })),
);

export const SYSTEM_ROLES = {
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MEMBER: 'MEMBER',
  VIEWER: 'VIEWER',
};

const rbacCacheKey = (tenantId: string, userId: string) => `rbac:perms:${tenantId}:${userId}`;

/**
 * Initializes default system modules, permissions, and roles from the registry.
 */
export async function seedDefaultRbac(): Promise<void> {
  // 1. Synchronize all decentralized domain modules and their permissions into PostgreSQL
  await rbacRepo.syncSystemModules(SYSTEM_MODULE_DEFINITIONS);

  // 2. Ensure global system roles exist (tenantId is null)
  const allPerms = await rbacRepo.findAllPermissions();
  const permsMap = new Map(allPerms.map((p) => [p.key, p.id]));

  const systemRolesToEnsure = [
    {
      name: SYSTEM_ROLES.OWNER,
      code: 'OWNER',
      description: 'Full control over the tenant, its members, and resources',
      permissions: allPerms.map((p) => p.key),
    },
    {
      name: SYSTEM_ROLES.ADMIN,
      code: 'ADMIN',
      description: 'Administrative access except destructive tenant operations',
      permissions: allPerms
        .map((p) => p.key)
        .filter((k) => !['tenants:delete', 'tenants:close'].includes(k)),
    },
    {
      name: SYSTEM_ROLES.MEMBER,
      code: 'MEMBER',
      description: 'Standard member with read/write access to files and view access to tenant',
      permissions: [
        'tenants:read',
        'members:read',
        'files:read',
        'files:write',
        'files:create',
        'files:update',
        'addresses:read',
        'addresses:write',
        'chat:read',
        'chat:write',
        'whatsapp:account:read',
        'whatsapp:phone-number:read',
        'whatsapp:template:read',
        'whatsapp:message:read',
        'whatsapp:message:send',
        'whatsapp:contact:read',
        'whatsapp:contact:manage',
        'whatsapp:conversation:read',
        'whatsapp:conversation:reply',
        'leads:read',
        'leads:create',
        'leads:update',
      ],
    },
    {
      name: SYSTEM_ROLES.VIEWER,
      code: 'VIEWER',
      description: 'Read-only access to tenant files and info',
      permissions: [
        'tenants:read',
        'members:read',
        'files:read',
        'addresses:read',
        'chat:read',
        'whatsapp:account:read',
        'whatsapp:phone-number:read',
        'whatsapp:template:read',
        'whatsapp:message:read',
        'whatsapp:contact:read',
        'whatsapp:conversation:read',
        'whatsapp:usage:read',
        'leads:read',
      ],
    },
  ];

  for (const roleDef of systemRolesToEnsure) {
    const [existing] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.name, roleDef.name), isNull(roles.tenantId)))
      .limit(1);

    let roleId = existing?.id;
    if (!roleId) {
      const created = await rbacRepo.createRole({
        name: roleDef.name,
        code: roleDef.code,
        description: roleDef.description,
        scope: 'TENANT',
        isActive: true,
        isSystem: true,
        tenantId: null,
      });
      roleId = created.id;
    } else if (existing && !existing.code) {
      await rbacRepo.updateRole(existing.id, {
        name: roleDef.name,
        description: roleDef.description,
        isActive: true,
      });
      await db.update(roles).set({ code: roleDef.code }).where(eq(roles.id, existing.id));
    }

    // Attach permissions
    const permIds = roleDef.permissions
      .map((k) => permsMap.get(k))
      .filter((id): id is string => !!id);

    await rbacRepo.setRolePermissions(roleId, permIds);
  }
  // Correct existing built-in ADMIN grants as well as newly seeded defaults; custom roles are preserved.
  await db.delete(rolePermissions).where(
    and(
      inArray(
        rolePermissions.roleId,
        db
          .select({ id: roles.id })
          .from(roles)
          .where(and(eq(roles.isSystem, true), eq(roles.code, 'ADMIN'))),
      ),
      inArray(
        rolePermissions.permissionId,
        db
          .select({ id: permissions.id })
          .from(permissions)
          .where(eq(permissions.key, 'tenants:close')),
      ),
    ),
  );
  await invalidateAuthorizationCache();
}

/**
 * High performance resolution of effective user permissions within a tenant, cached in Redis.
 */
export async function resolveUserPermissions(
  tenantId: string,
  userId: string,
): Promise<EffectivePermissionsResult> {
  return cache.wrap(
    await authorizationCacheKey(tenantId, rbacCacheKey(tenantId, userId)),
    300,
    async () => {
      return rbacRepo.getEffectivePermissions(tenantId, userId);
    },
  );
}

/**
 * Invalidate cached permissions when roles or memberships change.
 */
export async function invalidateRbacCache(tenantId: string, _userId?: string): Promise<void> {
  await invalidateAuthorizationCache(tenantId);
}

/**
 * Creates custom tenant role.
 */
export async function createCustomTenantRole(
  tenantId: string,
  data: dto.CreateRoleDto,
  callerUserId?: string,
): Promise<{
  id: string;
  name: string;
  code: string;
  scope: string;
  isActive: boolean;
  permissions: string[];
}> {
  const { name, code, description } = data;
  const scope = 'TENANT' as const;
  const isActive = data.isActive ?? true;
  const permissionKeys = data.permissions ?? [];

  if (data.scope && data.scope !== 'TENANT') {
    throw AppError.badRequest('Workspace roles must have TENANT scope');
  }

  // 1. Validate permissions existence
  const allPerms = await rbacRepo.findAllPermissions();
  const permsMap = new Map(allPerms.map((p) => [p.key, p]));

  const unknownKeys = permissionKeys.filter((k) => !permsMap.has(k));
  if (unknownKeys.length > 0) {
    throw AppError.badRequest(`Unknown permission key(s): ${unknownKeys.join(', ')}`);
  }

  // 2. Scope enforcement: tenant roles cannot contain platform-scoped permissions
  const mismatched = permissionKeys.map((k) => permsMap.get(k)!).filter((p) => p.scope !== scope);
  if (mismatched.length > 0) {
    throw AppError.badRequest(
      `Permission scope mismatch: cannot assign ${mismatched[0]?.scope} permission (${mismatched[0]?.key}) to a ${scope} role`,
    );
  }

  // 3. Actor grantability check (caller cannot grant permissions caller does not possess)
  if (callerUserId) {
    const callerPerms = await rbacRepo.getEffectivePermissions(tenantId, callerUserId);
    const isOwner = callerPerms.roles.includes('OWNER');
    if (!isOwner) {
      const unauthorized = permissionKeys.filter((k) => !callerPerms.permissions.includes(k));
      if (unauthorized.length > 0) {
        throw AppError.forbidden(
          `Unauthorized grant: You cannot grant permissions you do not possess (${unauthorized.join(', ')})`,
        );
      }
    }
  }

  // 4. Stable code validation and conflict check
  const stableCode = (code ?? name)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_');
  const existingWithCode = await rbacRepo.findRoleByCode(stableCode, tenantId);
  if (existingWithCode) {
    throw AppError.conflict(`Role with code '${stableCode}' already exists in this workspace`);
  }

  // 5. Create role + permissions atomically
  const permIds = permissionKeys.map((k) => permsMap.get(k)!.id);
  const role = await rbacRepo.withTransaction(tenantId, async (tx) => {
    const created = await rbacRepo.createRole(
      {
        tenantId,
        name,
        code: stableCode,
        description,
        scope,
        isActive,
        isSystem: false,
      },
      tx,
    );
    await rbacRepo.setRolePermissions(created.id, permIds, tx);
    return created;
  });
  await invalidateRbacCache(tenantId);

  return {
    id: role.id,
    name: role.name,
    code: stableCode,
    scope,
    isActive,
    permissions: permissionKeys,
  };
}

/**
 * Updates custom tenant role.
 */
export async function updateCustomTenantRole(
  tenantId: string,
  roleId: string,
  data: dto.UpdateRoleDto,
  callerUserId?: string,
): Promise<{
  id: string;
  name: string;
  code: string | null;
  permissions: string[];
  isActive: boolean;
}> {
  const role = await rbacRepo.findRoleById(roleId);
  if (!role) throw AppError.notFound('Role not found');
  if (role.isSystem) {
    if (data.name && data.name !== role.name) {
      throw AppError.forbidden('Cannot rename built-in system roles');
    }
    if (data.isActive === false) {
      throw AppError.forbidden('Cannot deactivate built-in system roles');
    }
    throw AppError.forbidden('Cannot modify built-in system roles');
  }
  if (role.tenantId && role.tenantId !== tenantId) {
    throw AppError.forbidden('Role does not belong to this tenant');
  }

  let permIdsToSet: string[] | undefined;
  let finalPermissions: string[];
  if (data.permissions) {
    const allPerms = await rbacRepo.findAllPermissions();
    const permsMap = new Map(allPerms.map((p) => [p.key, p]));

    const unknownKeys = data.permissions.filter((k) => !permsMap.has(k));
    if (unknownKeys.length > 0) {
      throw AppError.badRequest(`Unknown permission key(s): ${unknownKeys.join(', ')}`);
    }

    // Scope check
    const mismatched = data.permissions
      .map((k) => permsMap.get(k)!)
      .filter((p) => p.scope !== role.scope);
    if (mismatched.length > 0) {
      throw AppError.badRequest(
        `Permission scope mismatch: cannot assign ${mismatched[0]?.scope} permission (${mismatched[0]?.key}) to a ${role.scope} role`,
      );
    }

    // Actor Grantability check
    if (callerUserId) {
      const callerPerms = await rbacRepo.getEffectivePermissions(tenantId, callerUserId);
      const isOwner = callerPerms.roles.includes('OWNER');
      if (!isOwner) {
        const unauthorized = data.permissions.filter((k) => !callerPerms.permissions.includes(k));
        if (unauthorized.length > 0) {
          throw AppError.forbidden(
            `Unauthorized grant: You cannot grant permissions you do not possess (${unauthorized.join(', ')})`,
          );
        }
      }
    }

    permIdsToSet = data.permissions.map((k) => permsMap.get(k)!.id);
    finalPermissions = data.permissions;
  } else {
    finalPermissions = await rbacRepo.getRolePermissionKeys(roleId);
  }

  await rbacRepo.withTransaction(tenantId, async (tx) => {
    if (data.name !== undefined || data.description !== undefined || data.isActive !== undefined) {
      await rbacRepo.updateRole(
        roleId,
        {
          name: data.name,
          description: data.description,
          isActive: data.isActive,
        },
        tx,
      );
    }
    if (permIdsToSet !== undefined) {
      await rbacRepo.setRolePermissions(roleId, permIdsToSet, tx);
    }
  });

  await invalidateRbacCache(tenantId);

  return {
    id: role.id,
    name: data.name ?? role.name,
    code: role.code,
    isActive: data.isActive ?? role.isActive,
    permissions: finalPermissions,
  };
}

/**
 * Deletes tenant role.
 */
export async function deleteTenantRole(tenantId: string, roleId: string): Promise<void> {
  const role = await rbacRepo.findRoleById(roleId);
  if (!role) throw AppError.notFound('Role not found');
  if (role.isSystem) throw AppError.forbidden('Cannot delete built-in system roles');
  if (role.tenantId && role.tenantId !== tenantId) {
    throw AppError.forbidden('Role does not belong to this tenant');
  }

  // Edge case safeguard: Cannot delete a role that still has active members assigned!
  const assignedCount = await rbacRepo.countMembersAssignedToRole(roleId);
  if (assignedCount > 0) {
    throw AppError.badRequest(
      `Cannot delete role "${role.name}" because it is currently assigned to ${assignedCount} member(s). Reassign them first.`,
    );
  }

  const groupsCount = await rbacRepo.countGroupsAssignedToRole(roleId);
  if (groupsCount > 0) {
    throw AppError.badRequest(
      `Cannot delete role "${role.name}" because it is currently assigned to ${groupsCount} user group(s). Unbind them first.`,
    );
  }

  await rbacRepo.deleteRole(roleId, tenantId);
  await invalidateRbacCache(tenantId);
  if (tenantId) {
    await pbacService.invalidateRolePoliciesCache(tenantId, roleId);
  }
}

/**
 * Lists roles.
 */
export async function listRoles(
  tenantId: string | null,
  filters: dto.ListRolesFilterDto,
): Promise<ListRolesResult> {
  return rbacRepo.listRolesWithFilters(tenantId, filters);
}

/**
 * Retrieves role by id.
 */
export async function getRoleById(
  tenantId: string,
  roleId: string,
): Promise<RoleWithCountsAndPermissions> {
  const role = await rbacRepo.findRoleById(roleId);
  if (!role) throw AppError.notFound('Role not found');
  if (role.tenantId && role.tenantId !== tenantId) {
    throw AppError.forbidden('Role does not belong to this tenant');
  }

  const [usersCount, groupsCount, perms] = await Promise.all([
    rbacRepo.countMembersAssignedToRole(roleId),
    rbacRepo.countGroupsAssignedToRole(roleId),
    rbacRepo.getRolePermissionKeys(roleId),
  ]);

  return {
    ...role,
    assignedUsersCount: usersCount,
    assignedGroupsCount: groupsCount,
    permissions: perms,
  };
}

/**
 * Handles clone tenant role.
 */
export async function cloneTenantRole(
  tenantId: string,
  roleId: string,
  data: dto.CloneRoleDto,
  callerUserId?: string,
) {
  const sourceRole = await rbacRepo.findRoleById(roleId);
  if (!sourceRole) {
    throw AppError.notFound('Source role not found');
  }

  // Ensure role belongs to tenant or is a system role template
  if (sourceRole.tenantId && sourceRole.tenantId !== tenantId) {
    throw AppError.forbidden('Cannot clone a role from another workspace');
  }

  // Fetch permissions of source role
  const permissionKeys = await rbacRepo.getRolePermissionKeys(sourceRole.id);

  const cloneName = data.name.trim();
  const cloneDescription = data.description?.trim() || `Cloned from ${sourceRole.name}`;

  const cloned = await createCustomTenantRole(
    tenantId,
    {
      name: cloneName,
      description: cloneDescription,
      permissions: permissionKeys,
      scope: 'TENANT',
      isActive: true,
    },
    callerUserId,
  );

  if (callerUserId) {
    await auditRepo.createAuditLog({
      tenantId,
      action: 'ROLE.CLONED',
      entityType: 'AppRole',
      entityId: cloned.id,
      actorType: 'USER',
      actorUserId: callerUserId,
      metadata: {
        sourceRoleId: sourceRole.id,
        sourceRoleName: sourceRole.name,
        newRoleId: cloned.id,
        newRoleName: cloned.name,
        permissionsCount: permissionKeys.length,
      },
    });
  }

  return cloned;
}

/**
 * Handles explain member access.
 */
export async function explainMemberAccess(
  tenantId: string,
  memberId: string,
  permissionKey: string,
  target: Pick<
    dto.ExplainAccessQueryDto,
    'recordId' | 'targetType' | 'policyResource' | 'policyAction'
  > = {},
) {
  const member = await tenantsRepo.findTenantMemberById(memberId);
  if (!member || member.tenantId !== tenantId) {
    throw AppError.notFound('Member not found in this workspace');
  }

  const [permission] = await db
    .select()
    .from(permissions)
    .where(eq(permissions.key, permissionKey))
    .limit(1);

  if (!permission) {
    throw AppError.notFound(`Permission '${permissionKey}' does not exist`);
  }

  // Check if module is disabled for tenant
  let isModuleEnabled = true;
  let moduleName = 'Core';
  if (permission.moduleId) {
    const [mod] = await db
      .select()
      .from(appModules)
      .where(eq(appModules.id, permission.moduleId))
      .limit(1);
    if (mod) {
      moduleName = mod.name;
    }
    const [tenantMod] = await tenantDb()
      .select()
      .from(tenantModules)
      .where(
        and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.moduleId, permission.moduleId)),
      )
      .limit(1);
    if (tenantMod && !tenantMod.isEnabled) {
      isModuleEnabled = false;
    }
  }

  if (permissionKey.startsWith('leads:') && !(await isModuleAvailable('leads', tenantId)))
    isModuleEnabled = false;

  // Check effective permissions and provenance
  const effective = await rbacRepo.getEffectivePermissions(tenantId, member.userId);
  const isOwner = effective.roles.some((r) => r.toUpperCase() === 'OWNER');

  const directRoles = await rbacRepo.getMemberRoles(member.id);
  const directRoleMatches: string[] = [];
  for (const r of directRoles) {
    const rolePerms = await rbacRepo.getRolePermissionKeys(r.id);
    if (rolePerms?.includes(permissionKey)) {
      directRoleMatches.push(r.name);
    }
  }

  // Check group roles
  const groupRoles = await tenantDb()
    .select({
      groupName: userGroups.name,
      roleId: roles.id,
      roleName: roles.name,
    })
    .from(userGroupMembers)
    .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
    .innerJoin(userGroupRoles, eq(userGroupMembers.groupId, userGroupRoles.groupId))
    .innerJoin(roles, eq(userGroupRoles.roleId, roles.id))
    .where(
      and(
        eq(userGroupMembers.userId, member.userId),
        eq(userGroupMembers.tenantId, tenantId),
        eq(userGroups.status, 'ACTIVE'),
        eq(roles.isActive, true),
      ),
    );

  const groupRoleMatches: Array<{ groupName: string; roleName: string }> = [];
  for (const gr of groupRoles) {
    const rolePerms = await rbacRepo.getRolePermissionKeys(gr.roleId);
    if (rolePerms?.includes(permissionKey)) {
      groupRoleMatches.push({ groupName: gr.groupName, roleName: gr.roleName });
    }
  }

  const reasons: Array<{
    source:
      | 'OWNER'
      | 'DIRECT_ROLE'
      | 'GROUP_ROLE'
      | 'MODULE_DISABLED'
      | 'PBAC_DENY'
      | 'PBAC_CONDITIONAL'
      | 'MEMBER_INACTIVE'
      | 'CONTEXT_INACTIVE';
    granted: boolean;
    name: string;
    detail: string;
  }> = [];

  if (!isModuleEnabled) {
    reasons.push({
      source: 'MODULE_DISABLED',
      granted: false,
      name: moduleName,
      detail: `Module '${moduleName}' is disabled in workspace settings, blocking access.`,
    });
  }

  if (isOwner) {
    reasons.push({
      source: 'OWNER',
      granted: isModuleEnabled,
      name: 'Owner',
      detail: isModuleEnabled
        ? 'User is an organization Owner with unrestricted access to enabled modules.'
        : 'User is Owner, but the parent module is disabled in workspace settings.',
    });
  }

  for (const rName of directRoleMatches) {
    reasons.push({
      source: 'DIRECT_ROLE',
      granted: isModuleEnabled,
      name: rName,
      detail: `Permission granted via directly assigned role '${rName}'.`,
    });
  }

  for (const gr of groupRoleMatches) {
    reasons.push({
      source: 'GROUP_ROLE',
      granted: isModuleEnabled,
      name: `${gr.groupName} (${gr.roleName})`,
      detail: `Permission granted via membership in group '${gr.groupName}' with role '${gr.roleName}'.`,
    });
  }

  let isGranted =
    isModuleEnabled &&
    (isOwner ||
      effective.permissions.includes(permissionKey) ||
      effective.permissions.includes('*'));
  let requiresRecord = false;
  const policyTargets = permissionPolicyTargets(permissionKey);
  if (Boolean(target.policyResource) !== Boolean(target.policyAction))
    throw AppError.badRequest('Choose both a policy resource and action');
  const chosen = target.policyResource
    ? policyTargets.find(
        (item) => item.resource === target.policyResource && item.action === target.policyAction,
      )
    : policyTargets.length === 1
      ? policyTargets[0]
      : undefined;
  if (target.policyResource && !chosen)
    throw AppError.badRequest('Policy operation does not match this permission');
  const requiresOperation = !chosen && policyTargets.length > 1;
  const [account] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, member.userId))
    .limit(1);
  const [workspace] = await db
    .select({ status: tenants.status, deletedAt: tenants.deletedAt })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (
    account?.status !== 'ACTIVE' ||
    !workspace ||
    workspace.deletedAt ||
    !['ACTIVE', 'TRIALING'].includes(workspace.status)
  ) {
    isGranted = false;
    reasons.push({
      source: 'CONTEXT_INACTIVE',
      granted: false,
      name: 'Inactive account or workspace',
      detail: 'The account or workspace cannot currently serve authenticated operations.',
    });
  }
  if (member.status !== 'ACTIVE' || member.deletedAt) {
    isGranted = false;
    reasons.push({
      source: 'MEMBER_INACTIVE',
      granted: false,
      name: 'Inactive membership',
      detail: 'Membership is suspended, removed or expired.',
    });
  }
  if (isGranted && requiresOperation) {
    isGranted = false;
    reasons.push({
      source: 'PBAC_CONDITIONAL',
      granted: false,
      name: 'Operation required',
      detail:
        'This permission protects several policy operations. Choose the resource and action to explain.',
    });
  }

  if (target.recordId && policyTargets.length === 0)
    throw AppError.badRequest('This permission has no stored policy target');
  const selectedRecord =
    isGranted && target.recordId && chosen
      ? await loadPolicyTarget(tenantId, chosen.resource, target.recordId, target.targetType)
      : undefined;

  if (isGranted && !isOwner && permissionKey.includes(':')) {
    const resourceType = chosen?.resource;
    const action = chosen?.action;
    if (resourceType && action && isValidAction(resourceType, action)) {
      const actor = await buildActorContextForMember({
        tenantId,
        userId: member.userId,
        memberId: member.id,
        roleKeys: effective.roles,
        groupIds: effective.groupIds,
        groupSlugs: effective.groupSlugs,
      });
      const policySet = await pbacService.getEffectivePolicies(
        tenantId,
        effective.roleIds ?? [],
        resourceType,
        action,
        effective.groupIds,
      );
      const invalidDeny = policySet.some(
        (policy) =>
          policy.effect === 'deny' && !arePolicyConditionsValid(policy.resource, policy.conditions),
      );
      requiresRecord =
        !invalidDeny &&
        policySet.some(
          (policy) =>
            arePolicyConditionsValid(policy.resource, policy.conditions) &&
            !(
              typeof policy.conditions === 'object' &&
              policy.conditions !== null &&
              'always' in policy.conditions &&
              policy.conditions.always === true
            ),
        );
      const record = selectedRecord;
      if (record) requiresRecord = false;
      const pbacResult = await pbacService.evaluateAccess(
        tenantId,
        effective.roleIds ?? [],
        resourceType,
        action,
        { actor, resource: record, env: { currentTime: new Date() } },
      );

      if (requiresRecord) {
        isGranted = false;
        reasons.push({
          source: 'PBAC_CONDITIONAL',
          granted: false,
          name: 'Record required',
          detail:
            'Access depends on the target record; evaluate a specific record to determine the result.',
        });
      }

      if (!requiresRecord && !pbacResult.allowed) {
        isGranted = false;
        const denyTrace = pbacResult.traces.find((t) => t.matched && t.effect === 'deny');
        reasons.push({
          source: 'PBAC_DENY',
          granted: false,
          name: denyTrace?.policyName ?? 'PBAC Policy',
          detail:
            pbacResult.effect === 'deny'
              ? 'Access is explicitly denied by a PBAC policy.'
              : 'No applicable policy allows this operation.',
        });
      }
    }
  }

  if (reasons.length === 0) {
    reasons.push({
      source: 'DIRECT_ROLE',
      granted: false,
      name: 'No Matching Grants',
      detail: 'None of the user’s assigned roles or group memberships grant this permission.',
    });
  }

  return {
    allowed: isGranted,
    requiresRecord,
    requiresOperation,
    policyTargets,
    recordId: target.recordId ?? null,
    permission: permissionKey,
    permissionName: permission.name,
    moduleName,
    memberId: member.id,
    userId: member.userId,
    isOwner,
    isModuleEnabled,
    reasons,
  };
}

/** Lists modules with permissions. */
export async function listModulesWithPermissions(): Promise<ModuleWithPermissions[]> {
  return rbacRepo.findAllModulesWithPermissions();
}

/**
 * Retrieves module by id.
 */
export async function getModuleById(moduleId: string): Promise<ModuleWithPermissions> {
  const module = await rbacRepo.findModuleById(moduleId);
  if (!module) throw AppError.notFound('Module not found');

  const perms = await rbacRepo.findPermissionsByModuleId(moduleId);
  return {
    ...module,
    permissions: perms,
  };
}

/**
 * Creates module.
 */
export async function createModule(data: dto.CreateModuleDto): Promise<ModuleWithPermissions> {
  const existing = await rbacRepo.findModuleByKey(data.key);
  if (existing) {
    throw AppError.conflict(`Module with key '${data.key}' already exists`);
  }

  if (data.permissions && data.permissions.length > 0) {
    for (const p of data.permissions) {
      const existingPerm = await rbacRepo.findPermissionByKey(p.key);
      if (existingPerm) {
        throw AppError.conflict(`Permission with key '${p.key}' already exists`);
      }
    }
  }

  const createdModule = await rbacRepo.createModule({
    key: data.key,
    name: data.name,
    description: data.description,
    icon: data.icon,
    sortOrder: data.sortOrder ?? 0,
    isSystem: false,
  });

  let createdPerms: Permission[] = [];
  if (data.permissions && data.permissions.length > 0) {
    createdPerms = await rbacRepo.createPermissionsBatch(
      data.permissions.map((p) => ({
        moduleId: createdModule.id,
        key: p.key,
        name: p.name,
        description: p.description,
        action: p.action ?? 'manage',
        category: data.name,
      })),
    );
  }

  await invalidateAuthorizationCache();

  return {
    ...createdModule,
    permissions: createdPerms,
  };
}

/**
 * Updates module.
 */
export async function updateModule(
  moduleId: string,
  data: dto.UpdateModuleDto,
): Promise<AppModule> {
  const module = await rbacRepo.findModuleById(moduleId);
  if (!module) throw AppError.notFound('Module not found');

  const updated = await rbacRepo.updateModule(moduleId, data);
  if (!updated) throw AppError.notFound('Module not found');

  await invalidateAuthorizationCache();
  return updated;
}

/**
 * Deletes module.
 */
export async function deleteModule(moduleId: string): Promise<void> {
  const module = await rbacRepo.findModuleById(moduleId);
  if (!module) throw AppError.notFound('Module not found');
  if (module.isSystem) throw AppError.forbidden('Cannot delete built-in system modules');

  await rbacRepo.deleteModule(moduleId);

  await invalidateAuthorizationCache();
}

/**
 * Creates permission.
 */
export async function createPermission(
  data: dto.CreatePermissionDto & { moduleId: string },
): Promise<Permission> {
  const module = await rbacRepo.findModuleById(data.moduleId);
  if (!module) throw AppError.notFound('Module not found');

  const existing = await rbacRepo.findPermissionByKey(data.key);
  if (existing) {
    throw AppError.conflict(`Permission with key '${data.key}' already exists`);
  }

  const created = await rbacRepo.createPermission({
    moduleId: data.moduleId,
    key: data.key,
    name: data.name,
    description: data.description,
    action: data.action ?? 'manage',
    category: module.name,
  });

  await invalidateAuthorizationCache();
  return created;
}

/**
 * Retrieves permission by id.
 */
export async function getPermissionById(permissionId: string): Promise<Permission> {
  const perm = await rbacRepo.findPermissionById(permissionId);
  if (!perm) throw AppError.notFound('Permission not found');
  return perm;
}

/**
 * Updates permission.
 */
export async function updatePermission(
  permissionId: string,
  data: dto.UpdatePermissionDto,
): Promise<Permission> {
  const perm = await rbacRepo.findPermissionById(permissionId);
  if (!perm) throw AppError.notFound('Permission not found');

  const updated = await rbacRepo.updatePermission(permissionId, data);
  if (!updated) throw AppError.notFound('Permission not found');

  await invalidateAuthorizationCache();
  return updated;
}

/**
 * Deletes permission.
 */
export async function deletePermission(permissionId: string): Promise<void> {
  const perm = await rbacRepo.findPermissionById(permissionId);
  if (!perm) throw AppError.notFound('Permission not found');

  const isSystemPerm = SYSTEM_PERMISSIONS.some((sp) => sp.key === perm.key);
  if (isSystemPerm) {
    throw AppError.forbidden('Cannot delete built-in system permissions');
  }

  await rbacRepo.deletePermission(permissionId);
  await invalidateAuthorizationCache();
}

/**
 * Lists tenant modules.
 */
export async function listTenantModules(tenantId: string) {
  return cache.wrap(
    await authorizationCacheKey(tenantId, `tenant:modules:${tenantId}`),
    300,
    async () => {
      return rbacRepo.getTenantModules(tenantId);
    },
  );
}

/**
 * Sets tenant module status.
 */
export async function setTenantModuleStatus(
  tenantId: string,
  moduleId: string,
  isEnabled: boolean,
): Promise<{ message: string; isEnabled: boolean }> {
  await rbacRepo.setTenantModuleEnabled(tenantId, moduleId, isEnabled);
  await invalidateRbacCache(tenantId);
  return {
    message: `Module ${isEnabled ? 'enabled' : 'disabled'} successfully for this tenant`,
    isEnabled,
  };
}
