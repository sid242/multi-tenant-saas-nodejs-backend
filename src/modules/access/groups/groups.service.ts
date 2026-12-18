import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import { policiesRepo } from '@/modules/access/pbac/admin/policies.repository';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import { rbacRepo, type EffectivePermissionsResult } from '@/modules/access/rbac/rbac.repository';
import { invalidateRbacCache } from '@/modules/access/rbac/rbac.service';
import { canonicalTenantRoleKey } from '@/modules/access/rbac/role-keys';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import {
  assertPlatformPermissionsGrantable,
  assertPlatformRoleGrantable,
} from '@/modules/platform/platform-grants';
import * as platformRepo from '@/modules/platform/platform.repository';
import { logPlatformAction } from '@/modules/platform/platform.repository';

import type {
  AddPlatformGroupMembersInput,
  AddTenantGroupMembersInput,
  BindPolicyInput,
  BindRoleInput,
  CreateGroupInput,
  ListGroupsQuery,
  UpdateGroupInput,
} from './groups.dto';
import { groupsRepo } from './groups.repository';

async function invalidateTenantGroupAccess(tenantId: string, userId?: string): Promise<void> {
  await pbacService.invalidateTenantCache(tenantId);
  await invalidateRbacCache(tenantId, userId);
}

/**
 * Enforces direct-assignment grant rules for tenant group role bindings and memberships:
 * only an Owner may touch the OWNER role, and callers cannot grant permissions they do not hold.
 */
export async function assertTenantRoleGrantable(
  tenantId: string,
  actorUserId: string,
  role: {
    id: string;
    code: string | null;
    tenantId: string | null;
    isSystem: boolean;
    scope: string;
    permissions?: string[];
  },
  actorEffective?: EffectivePermissionsResult,
): Promise<EffectivePermissionsResult> {
  const actorPerms =
    actorEffective ?? (await rbacRepo.getEffectivePermissions(tenantId, actorUserId));
  const actorIsOwner = actorPerms.roles.some((r) => r.toUpperCase() === 'OWNER');
  const isOwnerRole = canonicalTenantRoleKey(role) === 'OWNER';

  if (!actorIsOwner && isOwnerRole) {
    throw AppError.forbidden('Only an Owner can grant or revoke the Owner role');
  }

  if (!actorIsOwner) {
    const held = new Set(actorPerms.permissions ?? []);
    if (!held.has('*')) {
      const rolePerms = role.permissions ?? (await rbacRepo.getRolePermissionKeys(role.id));
      const missing = rolePerms.filter((p) => !held.has(p));
      if (missing.length > 0) {
        throw AppError.forbidden('You cannot assign a role containing permissions you do not hold');
      }
    }
  }

  return actorPerms;
}

export async function assertTenantGroupMembershipGrantable(
  tenantId: string,
  groupId: string,
  actorUserId: string,
): Promise<void> {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) throw AppError.notFound('User group not found');
  if (group.status === 'ARCHIVED') {
    throw AppError.badRequest('Cannot add members to an archived group');
  }

  const groupRoles = await groupsRepo.listGroupRoles(groupId);
  let actorPerms: EffectivePermissionsResult | undefined;
  for (const role of groupRoles) {
    if (role.isActive) {
      actorPerms = await assertTenantRoleGrantable(tenantId, actorUserId, role, actorPerms);
    }
  }
}

/**
 * Handles slugify.
 */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// ============================================================================
// TENANT GROUP SERVICES
// ============================================================================

/**
 * Creates tenant group.
 */
export async function createTenantGroup(
  tenantId: string,
  actorUserId: string,
  input: CreateGroupInput,
) {
  const slug = input.slug ? input.slug.toLowerCase() : slugify(input.name);
  if (!slug) {
    throw AppError.badRequest('Invalid group name for slug generation');
  }

  const existing = await groupsRepo.findGroupBySlug(slug, 'TENANT', tenantId);
  if (existing) {
    throw AppError.conflict(`A group with slug "${slug}" already exists in this workspace`);
  }

  const defaults = await memberOrgDefaults(tenantId, actorUserId, tenantDb());
  const scope = {
    departmentId: input.departmentId === undefined ? defaults.departmentId : input.departmentId,
    shiftId: input.shiftId === undefined ? defaults.shiftId : input.shiftId,
  };
  await validateOrgScope(tenantId, scope, tenantDb());
  const group = await groupsRepo.createGroup({
    ...scope,
    name: input.name,
    slug,
    description: input.description ?? null,
    scope: 'TENANT',
    tenantId,
    status: 'ACTIVE',
    createdBy: actorUserId,
    updatedBy: actorUserId,
  });

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:create',
    entityType: 'UserGroup',
    entityId: group.id,
    metadata: {
      name: group.name,
      slug: group.slug,
      scope: 'TENANT',
    },
  });

  return group;
}

/**
 * Lists tenant groups.
 */
export async function listTenantGroups(tenantId: string, query: ListGroupsQuery) {
  return groupsRepo.listGroups({
    scope: 'TENANT',
    tenantId,
    search: query.search,
    status: query.status,
    roleId: query.roleId,
    page: query.page,
    limit: query.limit,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });
}

/**
 * Retrieves tenant group.
 */
export async function getTenantGroup(tenantId: string, groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }
  return group;
}

/**
 * Updates tenant group.
 */
export async function updateTenantGroup(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  input: UpdateGroupInput,
) {
  await validateOrgScope(tenantId, input, tenantDb());
  const existing = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!existing) {
    throw AppError.notFound('User group not found');
  }

  if (existing.status === 'ARCHIVED' && input.status !== 'ACTIVE') {
    throw AppError.badRequest(
      'Cannot modify an archived group unless restoring it to ACTIVE status',
    );
  }

  let newSlug: string | undefined = undefined;
  if (input.slug && input.slug.toLowerCase() !== existing.slug) {
    const slugCheck = await groupsRepo.findGroupBySlug(
      input.slug.toLowerCase(),
      'TENANT',
      tenantId,
    );
    if (slugCheck && slugCheck.id !== groupId) {
      throw AppError.conflict(`A group with slug "${input.slug}" already exists in this workspace`);
    }
    newSlug = input.slug.toLowerCase();
  }

  const updated = await groupsRepo.updateGroup(groupId, 'TENANT', tenantId, {
    ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
    ...(input.shiftId !== undefined ? { shiftId: input.shiftId } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(newSlug ? { slug: newSlug } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.status
      ? { status: input.status, archivedAt: input.status === 'ARCHIVED' ? new Date() : null }
      : {}),
    updatedBy: actorUserId,
  });

  if (!updated) {
    throw AppError.notFound('User group not found');
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:update',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      before: { name: existing.name, slug: existing.slug, status: existing.status },
      after: { name: updated.name, slug: updated.slug, status: updated.status },
    },
  });

  if (input.status && input.status !== existing.status) {
    await invalidateTenantGroupAccess(tenantId);
  }

  return updated;
}

/**
 * Handles archive tenant group.
 */
export async function archiveTenantGroup(tenantId: string, groupId: string, actorUserId: string) {
  const existing = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!existing) {
    throw AppError.notFound('User group not found');
  }

  if (existing.status === 'ARCHIVED') {
    return existing;
  }

  const archived = await groupsRepo.archiveGroup(groupId, 'TENANT', tenantId);
  if (!archived) {
    throw AppError.notFound('User group not found');
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:archive',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      name: existing.name,
      slug: existing.slug,
    },
  });

  await invalidateTenantGroupAccess(tenantId);

  return archived;
}

/**
 * Permanently deletes a tenant group and its bindings.
 */
export async function deleteTenantGroupPermanent(
  tenantId: string,
  groupId: string,
  actorUserId: string,
) {
  const existing = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!existing) {
    throw AppError.notFound('User group not found');
  }

  const deleted = await groupsRepo.deleteGroupPermanent(groupId, 'TENANT', tenantId);
  if (!deleted) {
    throw AppError.notFound('User group not found');
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:delete',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      name: existing.name,
      slug: existing.slug,
      permanent: true,
    },
  });

  await invalidateTenantGroupAccess(tenantId);

  return deleted;
}

/**
 * Adds tenant group members.
 */
export async function addTenantGroupMembers(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  input: AddTenantGroupMembersInput,
) {
  await assertTenantGroupMembershipGrantable(tenantId, groupId, actorUserId);

  // 1. Verify that EVERY target user is an active member of this exact tenant
  const activeTenantUserIds = await groupsRepo.validateActiveTenantMembers(tenantId, input.userIds);
  const inactiveOrNonMembers = input.userIds.filter((id) => !activeTenantUserIds.includes(id));
  if (inactiveOrNonMembers.length > 0) {
    throw AppError.badRequest('One or more users are not active members of this organization', {
      invalidUserIds: inactiveOrNonMembers,
    });
  }

  // 2. Identify members already in this group
  const existingGroupMemberIds = await groupsRepo.findExistingMemberIds(
    groupId,
    input.userIds,
    'TENANT',
  );

  const newMemberIds = input.userIds.filter((id) => !existingGroupMemberIds.includes(id));
  if (newMemberIds.length === 0) {
    return {
      addedCount: 0,
      skippedCount: existingGroupMemberIds.length,
      groupId,
    };
  }

  const newMembersPayload = newMemberIds.map((userId) => ({
    groupId,
    userId,
    tenantId,
    addedBy: actorUserId,
  }));

  const added = await groupsRepo.addGroupMembers(newMembersPayload);

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:members_added',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      addedUserIds: newMemberIds,
      totalAdded: added.length,
    },
  });

  // Invalidate RBAC & PBAC caches for the tenant
  await invalidateTenantGroupAccess(tenantId);

  return {
    addedCount: added.length,
    skippedCount: existingGroupMemberIds.length,
    groupId,
  };
}

/**
 * Removes tenant group member.
 */
export async function removeTenantGroupMember(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  targetUserId: string,
) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  const removed = await groupsRepo.removeGroupMember(groupId, targetUserId, 'TENANT', tenantId);
  if (!removed) {
    throw AppError.notFound('Member is not in this user group');
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:member_removed',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      removedUserId: targetUserId,
    },
  });

  // Invalidate RBAC & PBAC cache for the removed user
  await invalidateTenantGroupAccess(tenantId, targetUserId);

  return { success: true };
}

/**
 * Lists tenant group members.
 */
export async function listTenantGroupMembers(
  tenantId: string,
  groupId: string,
  page = 1,
  limit = 20,
) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  return groupsRepo.listTenantGroupMembers(groupId, tenantId, page, limit);
}

// ----------------------------------------------------------------------------
// Tenant Group Role Binding Services
// ----------------------------------------------------------------------------

/**
 * Handles bind tenant group role.
 */
export async function bindTenantGroupRole(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  input: BindRoleInput,
) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }
  if (group.status === 'ARCHIVED') {
    throw AppError.badRequest('Cannot bind roles to an archived group');
  }

  const roleIdsToBind = Array.from(new Set(input.roleIds));

  const rolesToBind: Array<{ id: string; name: string }> = [];
  let actorPerms: EffectivePermissionsResult | undefined;

  for (const rId of roleIdsToBind) {
    const role = await rbacRepo.findRoleById(rId);
    if (!role) {
      throw AppError.notFound(`Role not found: ${rId}`);
    }

    // Scope enforcement: tenant group can only bind tenant roles
    if (role.scope !== 'TENANT') {
      throw AppError.badRequest('Cannot bind a platform role to a tenant user group');
    }

    // Cross-tenant mismatch enforcement
    if (role.tenantId && role.tenantId !== tenantId) {
      throw AppError.badRequest(`Role "${role.name}" does not belong to this organization`);
    }

    actorPerms = await assertTenantRoleGrantable(tenantId, actorUserId, role, actorPerms);
    rolesToBind.push({ id: role.id, name: role.name });
  }

  const boundRoles: Array<{ id: string; name: string }> = [];
  for (const role of rolesToBind) {
    await groupsRepo.bindRoleToGroup(groupId, role.id);
    boundRoles.push(role);
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:role_bound',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      roleIds: boundRoles.map((r) => r.id),
      roleNames: boundRoles.map((r) => r.name),
      count: boundRoles.length,
      reason: input.reason,
    },
  });

  // Invalidate RBAC & PBAC cache for all users in the tenant
  await invalidateTenantGroupAccess(tenantId);

  return {
    success: true,
    groupId,
    roleId: boundRoles[0]?.id,
    roleName: boundRoles[0]?.name,
    roles: boundRoles,
  };
}

/**
 * Handles unbind tenant group role.
 */
export async function unbindTenantGroupRole(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  roleId: string,
) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  const role = await rbacRepo.findRoleById(roleId);
  if (role && canonicalTenantRoleKey(role) === 'OWNER') {
    const actorPerms = await rbacRepo.getEffectivePermissions(tenantId, actorUserId);
    const actorIsOwner = actorPerms.roles.some((r) => r.toUpperCase() === 'OWNER');
    if (!actorIsOwner) {
      throw AppError.forbidden('Only an Owner can grant or revoke the Owner role');
    }
  }
  const unbindSuccess = await groupsRepo.unbindRoleFromGroup(groupId, roleId);
  if (!unbindSuccess) {
    throw AppError.notFound('Role is not bound to this user group');
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:role_unbound',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      roleId,
      roleName: role?.name,
    },
  });

  // Invalidate RBAC & PBAC cache for all users in the tenant
  await invalidateTenantGroupAccess(tenantId);

  return { success: true };
}

/**
 * Lists tenant group roles.
 */
export async function listTenantGroupRoles(tenantId: string, groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  return groupsRepo.listGroupRoles(groupId);
}

/**
 * Retrieves tenant group permissions.
 */
export async function getTenantGroupPermissions(tenantId: string, groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  const permissions = await groupsRepo.getGroupContributedPermissions(groupId);
  return {
    groupId,
    groupName: group.name,
    permissions,
  };
}

// ----------------------------------------------------------------------------
// Tenant Group Policy Binding Services
// ----------------------------------------------------------------------------

/**
 * Lists tenant group policies.
 */
export async function listTenantGroupPolicies(tenantId: string, groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  return groupsRepo.listGroupPolicies(groupId, 'TENANT', tenantId);
}

/**
 * Handles bind tenant group policy.
 */
export async function bindTenantGroupPolicy(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  input: BindPolicyInput,
) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }
  if (group.status === 'ARCHIVED') {
    throw AppError.badRequest('Cannot bind policies to an archived group');
  }

  const policyIds = Array.from(new Set(input.policyIds));
  const boundPolicies: Array<{ id: string; name: string }> = [];

  for (const policyId of policyIds) {
    const policy = await policiesRepo.findPolicyById(tenantId, policyId);
    if (!policy) {
      throw AppError.notFound(`Policy not found: ${policyId}`);
    }

    await groupsRepo.bindPolicyToGroup(groupId, policy.id, tenantId);
    boundPolicies.push({ id: policy.id, name: policy.name });
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:policy_bound',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      policyIds: boundPolicies.map((p) => p.id),
      policyNames: boundPolicies.map((p) => p.name),
      reason: input.reason,
    },
  });

  await pbacService.invalidateGroupPoliciesCache(tenantId, groupId);

  return {
    success: true,
    groupId,
    policies: boundPolicies,
  };
}

/**
 * Handles unbind tenant group policy.
 */
export async function unbindTenantGroupPolicy(
  tenantId: string,
  groupId: string,
  actorUserId: string,
  policyId: string,
) {
  const group = await groupsRepo.findGroupById(groupId, 'TENANT', tenantId);
  if (!group) {
    throw AppError.notFound('User group not found');
  }

  const policy = await policiesRepo.findPolicyById(tenantId, policyId);
  const removed = await groupsRepo.unbindPolicyFromGroup(groupId, policyId, 'TENANT', tenantId);
  if (!removed) {
    throw AppError.notFound('Policy is not bound to this user group');
  }

  await logSecurityEvent({
    tenantId,
    userId: actorUserId,
    action: 'group:policy_unbound',
    entityType: 'UserGroup',
    entityId: groupId,
    metadata: {
      policyId,
      policyName: policy?.name,
    },
  });

  await pbacService.invalidateGroupPoliciesCache(tenantId, groupId);

  return { success: true };
}

// ============================================================================
// PLATFORM GROUP SERVICES
// ============================================================================

/**
 * Creates platform group.
 */
export async function createPlatformGroup(actorStaffId: string, input: CreateGroupInput) {
  const slug = input.slug ? input.slug.toLowerCase() : slugify(input.name);
  if (!slug) {
    throw AppError.badRequest('Invalid group name for slug generation');
  }

  const existing = await groupsRepo.findGroupBySlug(slug, 'PLATFORM');
  if (existing) {
    throw AppError.conflict(`A platform group with slug "${slug}" already exists`);
  }

  const group = await groupsRepo.createGroup({
    name: input.name,
    slug,
    description: input.description ?? null,
    scope: 'PLATFORM',
    tenantId: null,
    status: 'ACTIVE',
    createdBy: actorStaffId,
    updatedBy: actorStaffId,
  });

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:create',
    targetType: 'platform_group',
    targetId: group.id,
    metadata: {
      name: group.name,
      slug: group.slug,
      scope: 'PLATFORM',
    },
  });

  return group;
}

/**
 * Lists platform groups.
 */
export async function listPlatformGroups(query: ListGroupsQuery) {
  return groupsRepo.listGroups({
    scope: 'PLATFORM',
    search: query.search,
    status: query.status,
    page: query.page,
    limit: query.limit,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });
}

/**
 * Retrieves platform group.
 */
export async function getPlatformGroup(groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }
  return group;
}

/**
 * Updates platform group.
 */
export async function updatePlatformGroup(
  groupId: string,
  actorStaffId: string,
  input: UpdateGroupInput,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const existing = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!existing) {
    throw AppError.notFound('Platform group not found');
  }

  if (existing.status === 'ARCHIVED' && input.status !== 'ACTIVE') {
    throw AppError.badRequest(
      'Cannot modify an archived group unless restoring it to ACTIVE status',
    );
  }

  let newSlug: string | undefined = undefined;
  if (input.slug && input.slug.toLowerCase() !== existing.slug) {
    const slugCheck = await groupsRepo.findGroupBySlug(input.slug.toLowerCase(), 'PLATFORM');
    if (slugCheck && slugCheck.id !== groupId) {
      throw AppError.conflict(`A platform group with slug "${input.slug}" already exists`);
    }
    newSlug = input.slug.toLowerCase();
  }

  const updated = await groupsRepo.updateGroup(groupId, 'PLATFORM', undefined, {
    ...(input.name ? { name: input.name } : {}),
    ...(newSlug ? { slug: newSlug } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.status
      ? { status: input.status, archivedAt: input.status === 'ARCHIVED' ? new Date() : null }
      : {}),
    updatedBy: actorStaffId,
  });

  if (!updated) {
    throw AppError.notFound('Platform group not found');
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:update',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      before: { name: existing.name, slug: existing.slug, status: existing.status },
      after: { name: updated.name, slug: updated.slug, status: updated.status },
    },
  });

  return updated;
}

/**
 * Handles archive platform group.
 */
export async function archivePlatformGroup(groupId: string, actorStaffId: string) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const existing = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!existing) {
    throw AppError.notFound('Platform group not found');
  }

  if (existing.status === 'ARCHIVED') {
    return existing;
  }

  const archived = await groupsRepo.archiveGroup(groupId, 'PLATFORM');
  if (!archived) {
    throw AppError.notFound('Platform group not found');
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:archive',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      name: existing.name,
      slug: existing.slug,
    },
  });

  return archived;
}

/**
 * Permanently deletes a platform group and its bindings.
 */
export async function deletePlatformGroupPermanent(groupId: string, actorStaffId: string) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const existing = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!existing) {
    throw AppError.notFound('Platform group not found');
  }

  const deleted = await groupsRepo.deleteGroupPermanent(groupId, 'PLATFORM');
  if (!deleted) {
    throw AppError.notFound('Platform group not found');
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:delete',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      name: existing.name,
      slug: existing.slug,
      permanent: true,
    },
  });

  return deleted;
}

/**
 * Adds platform group members.
 */
export async function addPlatformGroupMembers(
  groupId: string,
  actorStaffId: string,
  input: AddPlatformGroupMembersInput,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }
  if (group.status === 'ARCHIVED') {
    throw AppError.badRequest('Cannot add members to an archived group');
  }

  // 1. Verify that EVERY target staff is an active PlatformStaff member
  const activeStaffIds = await groupsRepo.validateActivePlatformStaff(input.staffIds);
  const inactiveStaffIds = input.staffIds.filter((id) => !activeStaffIds.includes(id));
  if (inactiveStaffIds.length > 0) {
    throw AppError.badRequest('One or more staff accounts are not active platform staff members', {
      invalidStaffIds: inactiveStaffIds,
    });
  }

  // 2. Identify staff members already in this group
  const existingGroupStaffIds = await groupsRepo.findExistingMemberIds(
    groupId,
    input.staffIds,
    'PLATFORM',
  );

  const newStaffIds = input.staffIds.filter((id) => !existingGroupStaffIds.includes(id));
  if (newStaffIds.length === 0) {
    return {
      addedCount: 0,
      skippedCount: existingGroupStaffIds.length,
      groupId,
    };
  }

  const newMembersPayload = newStaffIds.map((staffId) => ({
    groupId,
    staffId,
    addedBy: actorStaffId,
  }));

  const added = await groupsRepo.addGroupMembers(newMembersPayload);

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:members_added',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      addedStaffIds: newStaffIds,
      totalAdded: added.length,
    },
  });

  return {
    addedCount: added.length,
    skippedCount: existingGroupStaffIds.length,
    groupId,
  };
}

/**
 * Removes platform group member.
 */
export async function removePlatformGroupMember(
  groupId: string,
  actorStaffId: string,
  targetStaffId: string,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  const removed = await groupsRepo.removeGroupMember(groupId, targetStaffId, 'PLATFORM');
  if (!removed) {
    throw AppError.notFound('Staff member is not in this platform group');
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:member_removed',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      removedStaffId: targetStaffId,
    },
  });

  return { success: true };
}

/**
 * Lists platform group members.
 */
export async function listPlatformGroupMembers(groupId: string, page = 1, limit = 20) {
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  return groupsRepo.listPlatformGroupMembers(groupId, page, limit);
}

// ----------------------------------------------------------------------------
// Platform Group Role & Policy Binding Services
// ----------------------------------------------------------------------------

/**
 * Lists platform group roles.
 */
export async function listPlatformGroupRoles(groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  return groupsRepo.listPlatformGroupRoles(groupId);
}

/**
 * Handles bind platform group role.
 */
export async function bindPlatformGroupRole(
  groupId: string,
  actorStaffId: string,
  input: BindRoleInput,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  await Promise.all(
    input.roleIds.map((roleId) => assertPlatformRoleGrantable(actorStaffId, roleId)),
  );
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }
  if (group.status === 'ARCHIVED') {
    throw AppError.badRequest('Cannot bind roles to an archived platform group');
  }

  const roleIdsToBind = Array.from(new Set(input.roleIds));
  const boundRoles: Array<{ id: string; name: string }> = [];

  for (const rId of roleIdsToBind) {
    const role = await platformRepo.findRoleById(rId);
    if (!role) {
      throw AppError.notFound(`Platform role not found: ${rId}`);
    }

    await groupsRepo.bindPlatformRoleToGroup(groupId, rId);
    boundRoles.push({ id: role.id, name: role.name });
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:role_bound',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      roleIds: boundRoles.map((r) => r.id),
      roleNames: boundRoles.map((r) => r.name),
      reason: input.reason,
    },
  });

  return {
    success: true,
    groupId,
    roleId: boundRoles[0]?.id,
    roleName: boundRoles[0]?.name,
    roles: boundRoles,
  };
}

/**
 * Handles unbind platform group role.
 */
export async function unbindPlatformGroupRole(
  groupId: string,
  actorStaffId: string,
  roleId: string,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  const role = await platformRepo.findRoleById(roleId);
  const unbound = await groupsRepo.unbindPlatformRoleFromGroup(groupId, roleId);
  if (!unbound) {
    throw AppError.notFound('Role is not bound to this platform group');
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:role_unbound',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      roleId,
      roleName: role?.name,
    },
  });

  return { success: true };
}

/**
 * Retrieves platform group permissions.
 */
export async function getPlatformGroupPermissions(groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  const permissions = await groupsRepo.getPlatformGroupContributedPermissions(groupId);
  return {
    groupId,
    groupName: group.name,
    permissions,
  };
}

/**
 * Lists platform group policies.
 */
export async function listPlatformGroupPolicies(groupId: string) {
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  return groupsRepo.listGroupPolicies(groupId, 'PLATFORM');
}

/**
 * Handles bind platform group policy.
 */
export async function bindPlatformGroupPolicy(
  groupId: string,
  actorStaffId: string,
  input: BindPolicyInput,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  for (const policyId of input.policyIds) {
    const policy = await policiesRepo.findPlatformPolicyById(policyId);
    if (!policy) throw AppError.notFound('Platform policy not found');
    await assertPlatformPermissionsGrantable(actorStaffId, [`${policy.resource}:${policy.action}`]);
  }
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }
  if (group.status === 'ARCHIVED') {
    throw AppError.badRequest('Cannot bind policies to an archived platform group');
  }

  const policyIds = Array.from(new Set(input.policyIds));
  const boundPolicies: Array<{ id: string; name: string }> = [];

  for (const policyId of policyIds) {
    const policy = await policiesRepo.findPlatformPolicyById(policyId);
    if (!policy) {
      throw AppError.notFound(`Platform policy not found: ${policyId}`);
    }

    await groupsRepo.bindPolicyToGroup(groupId, policy.id);
    boundPolicies.push({ id: policy.id, name: policy.name });
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:policy_bound',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      policyIds: boundPolicies.map((p) => p.id),
      policyNames: boundPolicies.map((p) => p.name),
      reason: input.reason,
    },
  });

  return {
    success: true,
    groupId,
    policies: boundPolicies,
  };
}

/**
 * Handles unbind platform group policy.
 */
export async function unbindPlatformGroupPolicy(
  groupId: string,
  actorStaffId: string,
  policyId: string,
) {
  await assertPlatformGroupManageable(groupId, actorStaffId);
  const group = await groupsRepo.findGroupById(groupId, 'PLATFORM');
  if (!group) {
    throw AppError.notFound('Platform group not found');
  }

  const policy = await policiesRepo.findPlatformPolicyById(policyId);
  const removed = await groupsRepo.unbindPolicyFromGroup(groupId, policyId, 'PLATFORM');
  if (!removed) {
    throw AppError.notFound('Policy is not bound to this platform group');
  }

  await logPlatformAction({
    actorStaffId,
    action: 'platform_group:policy_unbound',
    targetType: 'platform_group',
    targetId: groupId,
    metadata: {
      policyId,
      policyName: policy?.name,
    },
  });

  return { success: true };
}

/** Membership edits and deny removal can grant access just as role attachment can. */
async function assertPlatformGroupManageable(groupId: string, actorStaffId: string): Promise<void> {
  const roles = await groupsRepo.listPlatformGroupRoles(groupId);
  for (const role of roles) {
    if (role.isActive) await assertPlatformRoleGrantable(actorStaffId, role.id);
  }
  const policies = await groupsRepo.listGroupPolicies(groupId, 'PLATFORM');
  for (const policy of [
    ...policies.directPolicies,
    ...policies.inheritedRolePolicies.map((entry) => entry.policy),
  ]) {
    if (policy.isActive)
      await assertPlatformPermissionsGrantable(actorStaffId, [
        `${policy.resource}:${policy.action}`,
      ]);
  }
}
