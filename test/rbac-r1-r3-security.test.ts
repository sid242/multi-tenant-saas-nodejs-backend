/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

import { closeDb } from '@/config/db';
import { cacheRedis, closeRedisClients } from '@/config/redis';
import { cache } from '@/lib/cache';
import { bindRoleDto } from '@/modules/access/groups/groups.dto';
import { groupsRepo } from '@/modules/access/groups/groups.repository';
import * as groupsService from '@/modules/access/groups/groups.service';
import * as tenantsMembersService from '@/modules/access/members/tenants-members.service';
import { createRoleDto } from '@/modules/access/rbac/rbac.dto';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';
import * as rbacService from '@/modules/access/rbac/rbac.service';
import { tenantsRepo } from '@/modules/tenants/tenants.repository';

const tenantId = '11111111-1111-4111-8111-111111111111';
const groupId = '22222222-2222-4222-8222-222222222222';
const actorUserId = '33333333-3333-4333-8333-333333333333';
const targetUserId = '44444444-4444-4444-8444-444444444444';
const ownerRoleId = '55555555-5555-4555-8555-555555555555';
const customRoleId = '66666666-6666-4666-8666-666666666666';
const memberId = '77777777-7777-4777-8777-777777777777';

const ownerRole = {
  id: ownerRoleId,
  tenantId: null,
  code: 'OWNER',
  name: 'OWNER',
  description: 'Workspace Owner',
  scope: 'TENANT',
  isActive: true,
  isSystem: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const customAdminRole = {
  id: customRoleId,
  tenantId,
  code: 'BILLING_ADMIN',
  name: 'Billing Admin',
  description: 'Manages billing',
  scope: 'TENANT',
  isActive: true,
  isSystem: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

after(async () => {
  await Promise.allSettled([closeRedisClients(), closeDb()]);
});

describe('R1: Group role binding and membership grant guards', () => {
  it('blocks non-owner from binding OWNER role to a group', async () => {
    const origFindGroup = groupsRepo.findGroupById;
    const origFindRole = rbacRepo.findRoleById;
    const origGetEffective = rbacRepo.getEffectivePermissions;
    const origBind = groupsRepo.bindRoleToGroup;

    let boundCalled = false;
    groupsRepo.findGroupById = async () =>
      ({ id: groupId, tenantId, scope: 'TENANT', status: 'ACTIVE', name: 'Admins' }) as any;
    rbacRepo.findRoleById = async () => ownerRole as any;
    rbacRepo.getEffectivePermissions = async () => ({
      roles: ['ADMIN'],
      permissions: ['groups:assign-roles', 'members:read'],
    });
    groupsRepo.bindRoleToGroup = async () => {
      boundCalled = true;
    };

    try {
      await assert.rejects(
        () =>
          groupsService.bindTenantGroupRole(tenantId, groupId, actorUserId, {
            roleIds: [ownerRoleId],
          }),
        (err: any) => err.status === 403 && /Owner/i.test(err.message),
      );
      assert.equal(boundCalled, false);
    } finally {
      groupsRepo.findGroupById = origFindGroup;
      rbacRepo.findRoleById = origFindRole;
      rbacRepo.getEffectivePermissions = origGetEffective;
      groupsRepo.bindRoleToGroup = origBind;
    }
  });

  it('blocks caller from binding a role with permissions they do not hold, without partial bindings', async () => {
    const origFindGroup = groupsRepo.findGroupById;
    const origFindRole = rbacRepo.findRoleById;
    const origGetEffective = rbacRepo.getEffectivePermissions;
    const origGetRolePerms = rbacRepo.getRolePermissionKeys;
    const origBind = groupsRepo.bindRoleToGroup;

    const validRoleId = '88888888-8888-4888-8888-888888888888';
    const boundCalls: string[] = [];

    groupsRepo.findGroupById = async () =>
      ({ id: groupId, tenantId, scope: 'TENANT', status: 'ACTIVE', name: 'Ops' }) as any;
    rbacRepo.findRoleById = async (id: string) => {
      if (id === validRoleId) {
        return {
          ...customAdminRole,
          id: validRoleId,
          code: 'VIEWER_CUSTOM',
          name: 'Viewer',
        } as any;
      }
      if (id === customRoleId) return customAdminRole as any;
      return null;
    };
    rbacRepo.getEffectivePermissions = async () => ({
      roles: ['ADMIN'],
      permissions: ['groups:assign-roles', 'members:read'],
    });
    rbacRepo.getRolePermissionKeys = async (id: string) =>
      id === validRoleId ? ['members:read'] : ['billing:manage'];
    groupsRepo.bindRoleToGroup = async (_gId: string, rId: string) => {
      boundCalls.push(rId);
    };

    try {
      await assert.rejects(
        () =>
          groupsService.bindTenantGroupRole(tenantId, groupId, actorUserId, {
            roleIds: [validRoleId, customRoleId],
          }),
        (err: any) => err.status === 403 && /do not hold/i.test(err.message),
      );
      assert.deepEqual(boundCalls, []);
    } finally {
      groupsRepo.findGroupById = origFindGroup;
      rbacRepo.findRoleById = origFindRole;
      rbacRepo.getEffectivePermissions = origGetEffective;
      rbacRepo.getRolePermissionKeys = origGetRolePerms;
      groupsRepo.bindRoleToGroup = origBind;
    }
  });

  it('allows an Owner to bind OWNER role to a group', async () => {
    const origFindGroup = groupsRepo.findGroupById;
    const origFindRole = rbacRepo.findRoleById;
    const origGetEffective = rbacRepo.getEffectivePermissions;
    const origBind = groupsRepo.bindRoleToGroup;
    const origDelPrefix = cache.delByPrefix;
    const origRedisSet = cacheRedis.set;

    let boundRoleId: string | null = null;
    groupsRepo.findGroupById = async () =>
      ({ id: groupId, tenantId, scope: 'TENANT', status: 'ACTIVE', name: 'Owners' }) as any;
    rbacRepo.findRoleById = async () => ownerRole as any;
    rbacRepo.getEffectivePermissions = async () => ({
      roles: ['OWNER'],
      permissions: ['*'],
    });
    groupsRepo.bindRoleToGroup = async (_gId: string, rId: string) => {
      boundRoleId = rId;
    };
    cache.delByPrefix = async () => {};
    (cacheRedis as any).set = async () => 'OK';

    try {
      const result = await groupsService.bindTenantGroupRole(tenantId, groupId, actorUserId, {
        roleIds: [ownerRoleId],
      });
      assert.equal(result.success, true);
      assert.equal(boundRoleId, ownerRoleId);
    } finally {
      groupsRepo.findGroupById = origFindGroup;
      rbacRepo.findRoleById = origFindRole;
      rbacRepo.getEffectivePermissions = origGetEffective;
      groupsRepo.bindRoleToGroup = origBind;
      cache.delByPrefix = origDelPrefix;
      (cacheRedis as any).set = origRedisSet;
    }
  });

  it('blocks non-owner from adding members to a group that holds OWNER', async () => {
    const origFindGroup = groupsRepo.findGroupById;
    const origListGroupRoles = groupsRepo.listGroupRoles;
    const origGetEffective = rbacRepo.getEffectivePermissions;
    const origAddMembers = groupsRepo.addGroupMembers;

    let addCalled = false;
    groupsRepo.findGroupById = async () =>
      ({ id: groupId, tenantId, scope: 'TENANT', status: 'ACTIVE', name: 'Owners' }) as any;
    groupsRepo.listGroupRoles = async () => [{ ...ownerRole, permissions: ['*'] }] as any;
    rbacRepo.getEffectivePermissions = async () => ({
      roles: ['ADMIN'],
      permissions: ['groups:manage-members'],
    });
    groupsRepo.addGroupMembers = async () => {
      addCalled = true;
      return [];
    };

    try {
      await assert.rejects(
        () =>
          groupsService.addTenantGroupMembers(tenantId, groupId, actorUserId, {
            userIds: [targetUserId],
          }),
        (err: any) => err.status === 403 && /Owner/i.test(err.message),
      );
      assert.equal(addCalled, false);
    } finally {
      groupsRepo.findGroupById = origFindGroup;
      groupsRepo.listGroupRoles = origListGroupRoles;
      rbacRepo.getEffectivePermissions = origGetEffective;
      groupsRepo.addGroupMembers = origAddMembers;
    }
  });

  it('blocks caller from adding members to a group holding permissions they do not hold', async () => {
    const origFindGroup = groupsRepo.findGroupById;
    const origListGroupRoles = groupsRepo.listGroupRoles;
    const origGetEffective = rbacRepo.getEffectivePermissions;
    const origAddMembers = groupsRepo.addGroupMembers;

    let addCalled = false;
    groupsRepo.findGroupById = async () =>
      ({ id: groupId, tenantId, scope: 'TENANT', status: 'ACTIVE', name: 'Billing' }) as any;
    groupsRepo.listGroupRoles = async () =>
      [{ ...customAdminRole, permissions: ['billing:manage'] }] as any;
    rbacRepo.getEffectivePermissions = async () => ({
      roles: ['ADMIN'],
      permissions: ['groups:manage-members'],
    });
    groupsRepo.addGroupMembers = async () => {
      addCalled = true;
      return [];
    };

    try {
      await assert.rejects(
        () =>
          groupsService.addTenantGroupMembers(tenantId, groupId, actorUserId, {
            userIds: [targetUserId],
          }),
        (err: any) => err.status === 403 && /do not hold/i.test(err.message),
      );
      assert.equal(addCalled, false);
    } finally {
      groupsRepo.findGroupById = origFindGroup;
      groupsRepo.listGroupRoles = origListGroupRoles;
      rbacRepo.getEffectivePermissions = origGetEffective;
      groupsRepo.addGroupMembers = origAddMembers;
    }
  });

  it('blocks non-owner from unbinding OWNER role from a group', async () => {
    const origFindGroup = groupsRepo.findGroupById;
    const origFindRole = rbacRepo.findRoleById;
    const origGetEffective = rbacRepo.getEffectivePermissions;
    const origUnbind = groupsRepo.unbindRoleFromGroup;

    let unbindCalled = false;
    groupsRepo.findGroupById = async () =>
      ({ id: groupId, tenantId, scope: 'TENANT', status: 'ACTIVE', name: 'Owners' }) as any;
    rbacRepo.findRoleById = async () => ownerRole as any;
    rbacRepo.getEffectivePermissions = async () => ({
      roles: ['ADMIN'],
      permissions: ['groups:assign-roles'],
    });
    groupsRepo.unbindRoleFromGroup = async () => {
      unbindCalled = true;
      return true;
    };

    try {
      await assert.rejects(
        () => groupsService.unbindTenantGroupRole(tenantId, groupId, actorUserId, ownerRoleId),
        (err: any) => err.status === 403 && /Owner/i.test(err.message),
      );
      assert.equal(unbindCalled, false);
    } finally {
      groupsRepo.findGroupById = origFindGroup;
      rbacRepo.findRoleById = origFindRole;
      rbacRepo.getEffectivePermissions = origGetEffective;
      groupsRepo.unbindRoleFromGroup = origUnbind;
    }
  });
});

describe('R2: System roles cannot be modified in rbac.service', () => {
  it('rejects changing permissions on a built-in system role', async () => {
    const origFindRole = rbacRepo.findRoleById;
    const origSetPerms = rbacRepo.setRolePermissions;

    let setPermsCalled = false;
    rbacRepo.findRoleById = async () =>
      ({
        id: customRoleId,
        tenantId: null,
        code: 'ADMIN',
        name: 'ADMIN',
        scope: 'TENANT',
        isActive: true,
        isSystem: true,
      }) as any;
    rbacRepo.setRolePermissions = async () => {
      setPermsCalled = true;
    };

    try {
      await assert.rejects(
        () =>
          rbacService.updateCustomTenantRole(
            tenantId,
            customRoleId,
            { permissions: ['members:read'] },
            actorUserId,
          ),
        (err: any) => err.status === 403 && /built-in system roles/i.test(err.message),
      );
      assert.equal(setPermsCalled, false);
    } finally {
      rbacRepo.findRoleById = origFindRole;
      rbacRepo.setRolePermissions = origSetPerms;
    }
  });

  it('rejects changing description on a built-in system role', async () => {
    const origFindRole = rbacRepo.findRoleById;
    const origUpdateRole = rbacRepo.updateRole;

    let updateCalled = false;
    rbacRepo.findRoleById = async () =>
      ({
        id: customRoleId,
        tenantId: null,
        code: 'MEMBER',
        name: 'MEMBER',
        scope: 'TENANT',
        isActive: true,
        isSystem: true,
      }) as any;
    rbacRepo.updateRole = async () => {
      updateCalled = true;
      return {} as any;
    };

    try {
      await assert.rejects(
        () =>
          rbacService.updateCustomTenantRole(
            tenantId,
            customRoleId,
            { description: 'Tampered description' },
            actorUserId,
          ),
        (err: any) => err.status === 403 && /built-in system roles/i.test(err.message),
      );
      assert.equal(updateCalled, false);
    } finally {
      rbacRepo.findRoleById = origFindRole;
      rbacRepo.updateRole = origUpdateRole;
    }
  });
});

describe('R3: Last-Owner invariant rejects expiring or future-dated OWNER replacement', () => {
  it('blocks giving the last remaining Owner an expiring OWNER grant (validTo)', async () => {
    const origFindMember = tenantsRepo.findTenantMemberById;
    const origGetRoles = rbacRepo.getMemberRoles;
    const origFindRolesByTenant = rbacRepo.findRolesByTenant;
    const origCountOwners = rbacRepo.countTenantOwners;

    tenantsRepo.findTenantMemberById = async () =>
      ({ id: memberId, tenantId, userId: targetUserId, status: 'ACTIVE' }) as any;
    rbacRepo.getMemberRoles = async () => [ownerRole as any];
    rbacRepo.findRolesByTenant = async () => [ownerRole as any];
    rbacRepo.countTenantOwners = async () => 1;

    try {
      const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
      await assert.rejects(
        () =>
          tenantsMembersService.updateMemberRole(tenantId, actorUserId, memberId, 'OWNER', {
            validTo: futureExpiry,
          }),
        (err: any) =>
          err.status === 400 && /Cannot demote the last remaining Owner/i.test(err.message),
      );
    } finally {
      tenantsRepo.findTenantMemberById = origFindMember;
      rbacRepo.getMemberRoles = origGetRoles;
      rbacRepo.findRolesByTenant = origFindRolesByTenant;
      rbacRepo.countTenantOwners = origCountOwners;
    }
  });

  it('blocks giving the last remaining Owner a future-dated OWNER grant (validFrom)', async () => {
    const origFindMember = tenantsRepo.findTenantMemberById;
    const origGetRoles = rbacRepo.getMemberRoles;
    const origFindRolesByTenant = rbacRepo.findRolesByTenant;
    const origCountOwners = rbacRepo.countTenantOwners;

    tenantsRepo.findTenantMemberById = async () =>
      ({ id: memberId, tenantId, userId: targetUserId, status: 'ACTIVE' }) as any;
    rbacRepo.getMemberRoles = async () => [ownerRole as any];
    rbacRepo.findRolesByTenant = async () => [ownerRole as any];
    rbacRepo.countTenantOwners = async () => 1;

    try {
      const futureStart = new Date(Date.now() + 86_400_000).toISOString();
      await assert.rejects(
        () =>
          tenantsMembersService.updateMemberRole(tenantId, actorUserId, memberId, 'OWNER', {
            validFrom: futureStart,
          }),
        (err: any) =>
          err.status === 400 && /Cannot demote the last remaining Owner/i.test(err.message),
      );
    } finally {
      tenantsRepo.findTenantMemberById = origFindMember;
      rbacRepo.getMemberRoles = origGetRoles;
      rbacRepo.findRolesByTenant = origFindRolesByTenant;
      rbacRepo.countTenantOwners = origCountOwners;
    }
  });

  it('allows expiring OWNER grant when another permanent active Owner exists', async () => {
    const origFindMember = tenantsRepo.findTenantMemberById;
    const origFindTenantMember = tenantsRepo.findTenantMember;
    const origBumpToken = tenantsRepo.bumpTenantMemberTokenVersion;
    const origGetRoles = rbacRepo.getMemberRoles;
    const origFindRolesByTenant = rbacRepo.findRolesByTenant;
    const origCountOwners = rbacRepo.countTenantOwners;
    const origRemoveRole = rbacRepo.removeRoleFromMember;
    const origAssignRole = rbacRepo.assignRoleToMember;
    const origWithTx = rbacRepo.withTransaction;
    const origDelPrefix = cache.delByPrefix;
    const origRedisSet = cacheRedis.set;

    let assignedValidTo: Date | null | undefined;
    tenantsRepo.findTenantMemberById = async () =>
      ({ id: memberId, tenantId, userId: targetUserId, status: 'ACTIVE' }) as any;
    tenantsRepo.findTenantMember = async () =>
      ({ id: 'op-member', tenantId, userId: actorUserId, status: 'ACTIVE' }) as any;
    tenantsRepo.bumpTenantMemberTokenVersion = async () => {};
    rbacRepo.getMemberRoles = async () => [ownerRole as any];
    rbacRepo.findRolesByTenant = async () => [ownerRole as any];
    rbacRepo.countTenantOwners = async () => 2;
    rbacRepo.withTransaction = async (_t, fn) => fn({} as any);
    rbacRepo.removeRoleFromMember = async () => {};
    rbacRepo.assignRoleToMember = async (_mId, _rId, _tId, opts) => {
      assignedValidTo = opts?.validTo;
      throw new Error('STOP_AFTER_ASSIGN');
    };
    cache.delByPrefix = async () => {};
    (cacheRedis as any).set = async () => 'OK';

    try {
      const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
      await assert.rejects(
        () =>
          tenantsMembersService.updateMemberRole(tenantId, actorUserId, memberId, 'OWNER', {
            validTo: futureExpiry,
          }),
        /STOP_AFTER_ASSIGN/,
      );
      assert.ok(assignedValidTo instanceof Date);
    } finally {
      tenantsRepo.findTenantMemberById = origFindMember;
      tenantsRepo.findTenantMember = origFindTenantMember;
      tenantsRepo.bumpTenantMemberTokenVersion = origBumpToken;
      rbacRepo.getMemberRoles = origGetRoles;
      rbacRepo.findRolesByTenant = origFindRolesByTenant;
      rbacRepo.countTenantOwners = origCountOwners;
      rbacRepo.withTransaction = origWithTx;
      rbacRepo.removeRoleFromMember = origRemoveRole;
      rbacRepo.assignRoleToMember = origAssignRole;
      cache.delByPrefix = origDelPrefix;
      (cacheRedis as any).set = origRedisSet;
    }
  });
});

describe('Medium & Low RBAC fixes', () => {
  it('blocks non-owner from demoting an Admin to a weaker role', async () => {
    const origFindMember = tenantsRepo.findTenantMemberById;
    const origFindTenantMember = tenantsRepo.findTenantMember;
    const origGetRoles = rbacRepo.getMemberRoles;
    const origFindRolesByTenant = rbacRepo.findRolesByTenant;

    const adminRole = {
      id: '99999999-9999-4999-8999-999999999999',
      tenantId: null,
      code: 'ADMIN',
      name: 'ADMIN',
      scope: 'TENANT',
      isActive: true,
      isSystem: true,
    };
    const memberRole = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      tenantId: null,
      code: 'MEMBER',
      name: 'MEMBER',
      scope: 'TENANT',
      isActive: true,
      isSystem: true,
    };
    const customAssignerRole = {
      id: customRoleId,
      tenantId,
      code: 'ROLE_ASSIGNER',
      name: 'Role Assigner',
      scope: 'TENANT',
      isActive: true,
      isSystem: false,
    };

    tenantsRepo.findTenantMemberById = async () =>
      ({ id: memberId, tenantId, userId: targetUserId, status: 'ACTIVE' }) as any;
    tenantsRepo.findTenantMember = async () =>
      ({ id: 'op-member', tenantId, userId: actorUserId, status: 'ACTIVE' }) as any;
    rbacRepo.getMemberRoles = async (mId: string) =>
      mId === memberId ? [adminRole as any] : [customAssignerRole as any];
    rbacRepo.findRolesByTenant = async () => [adminRole as any, memberRole as any];

    try {
      await assert.rejects(
        () => tenantsMembersService.updateMemberRole(tenantId, actorUserId, memberId, 'MEMBER'),
        (err: any) => err.status === 403 && /demote an Admin/i.test(err.message),
      );
    } finally {
      tenantsRepo.findTenantMemberById = origFindMember;
      tenantsRepo.findTenantMember = origFindTenantMember;
      rbacRepo.getMemberRoles = origGetRoles;
      rbacRepo.findRolesByTenant = origFindRolesByTenant;
    }
  });

  it('rejects scope: PLATFORM in workspace createRoleDto', () => {
    assert.throws(() => {
      createRoleDto.parse({
        name: 'Bad Role',
        scope: 'PLATFORM',
        permissions: ['members:read'],
      });
    });
  });

  it('does not retain expiresAt on bindRoleDto', () => {
    const parsed = bindRoleDto.parse({
      roleIds: [customRoleId],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    assert.equal('expiresAt' in parsed, false);
  });
});
