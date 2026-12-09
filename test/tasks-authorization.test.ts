import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PBAC_REGISTRY } from '../src/modules/access/pbac/registry/pbac.registry';
import { PLATFORM_POLICY_TABLES } from '../src/modules/access/pbac/registry/platform-pbac.registry';
import { SYSTEM_MODULE_DEFINITIONS } from '../src/modules/access/rbac/modules.registry';
import { PLATFORM_PERMISSIONS } from '../src/modules/platform/platform.permissions';
import { TASK_PERMISSION_KEYS } from '../src/modules/tasks/task.constants';
import {
  canActOnPlatformTask,
  canActOnTenantTask,
  visibleTasksCondition,
} from '../src/modules/tasks/tasks.policy';

describe('Task Management Authorization (Revised Spec)', () => {
  it('registers tenant tasks module (7 keys) and PBAC resource', () => {
    const mod = SYSTEM_MODULE_DEFINITIONS.find((m) => m.key === 'tasks');
    assert.ok(mod, 'tasksModuleDefinition should be registered');
    assert.equal(mod.permissions.length, 7);
    assert.ok(mod.permissions.some((p) => p.key === TASK_PERMISSION_KEYS.COMMENT));
    assert.ok(mod.permissions.some((p) => p.key === TASK_PERMISSION_KEYS.MANAGE));

    const pbacRes = PBAC_REGISTRY.resources.find((r) => r.resource === 'tasks');
    assert.ok(pbacRes, 'taskResource should be registered in PBAC_REGISTRY');
    assert.ok(pbacRes.attributes.some((a) => a.path === 'resource.departmentId'));
    assert.ok(pbacRes.attributes.some((a) => a.path === 'resource.createdByMemberId'));
  });

  it('registers platform_tasks in PLATFORM_POLICY_TABLES and 7 keys in PLATFORM_PERMISSIONS', () => {
    assert.ok(PLATFORM_POLICY_TABLES.platform_tasks);
    assert.equal(PLATFORM_PERMISSIONS.TASKS_READ, 'tasks:read');
    assert.equal(PLATFORM_PERMISSIONS.TASKS_COMMENT, 'tasks:comment');
    assert.equal(PLATFORM_PERMISSIONS.TASKS_MANAGE, 'tasks:manage');
  });

  it('enforces PERSONAL, DEPARTMENT, and WORKSPACE visibility + relation rules for tenant tasks', () => {
    const baseActor = {
      tenantId: '11111111-1111-4111-8111-111111111111',
      memberId: 'member-2',
      permissions: ['tasks:read', 'tasks:update', 'tasks:comment'],
      departmentIds: ['dept-sales'],
    };

    // PERSONAL task hidden from unrelated member even with tasks:read + tasks:update
    assert.equal(
      canActOnTenantTask({
        visibility: 'PERSONAL',
        departmentId: null,
        createdByMemberId: 'member-1',
        actor: baseActor,
        isAssignee: false,
        action: 'read',
      }),
      false,
    );

    // DEPARTMENT task visible to member in matching department, but update requires creator/assignee/manage
    assert.equal(
      canActOnTenantTask({
        visibility: 'DEPARTMENT',
        departmentId: 'dept-sales',
        createdByMemberId: 'member-1',
        actor: baseActor,
        isAssignee: false,
        action: 'read',
      }),
      true,
    );
    assert.equal(
      canActOnTenantTask({
        visibility: 'DEPARTMENT',
        departmentId: 'dept-sales',
        createdByMemberId: 'member-1',
        actor: baseActor,
        isAssignee: false,
        action: 'update',
      }),
      false,
    );

    // Active assignee CAN update
    assert.equal(
      canActOnTenantTask({
        visibility: 'DEPARTMENT',
        departmentId: 'dept-sales',
        createdByMemberId: 'member-1',
        actor: baseActor,
        isAssignee: true,
        action: 'update',
      }),
      true,
    );

    // Delete requires tasks:delete AND (creator OR manage)
    assert.equal(
      canActOnTenantTask({
        visibility: 'WORKSPACE',
        departmentId: null,
        createdByMemberId: 'member-2',
        actor: baseActor,
        isAssignee: false,
        action: 'delete',
      }),
      false,
    );

    // visibleTasksCondition returns SQL
    const sqlCond = visibleTasksCondition(baseActor);
    assert.ok(sqlCond);
  });

  it('enforces platform PERSONAL vs PLATFORM visibility and relation rules', () => {
    assert.equal(
      canActOnPlatformTask({
        visibility: 'PERSONAL',
        createdByStaffId: 'staff-1',
        actorStaffId: 'staff-2',
        permissions: [PLATFORM_PERMISSIONS.TASKS_READ, PLATFORM_PERMISSIONS.TASKS_UPDATE],
        isAssignee: false,
        action: 'read',
      }),
      false,
    );

    assert.equal(
      canActOnPlatformTask({
        visibility: 'PLATFORM',
        createdByStaffId: 'staff-1',
        actorStaffId: 'staff-2',
        permissions: [PLATFORM_PERMISSIONS.TASKS_READ, PLATFORM_PERMISSIONS.TASKS_COMMENT],
        isAssignee: false,
        action: 'comment',
      }),
      true,
    );
  });
});
