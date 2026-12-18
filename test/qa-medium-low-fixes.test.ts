import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';

import { AppError } from '@/lib/errors';
import * as platformStaffService from '@/modules/platform/identity/platform-staff.service';
import { globalSearch } from '@/modules/search/search.service';
import { calendarTasksQueryDto } from '@/modules/tasks/tasks.dto';

function makeDeps(
  overrides: Partial<platformStaffService.DeleteRoleDeps>,
): platformStaffService.DeleteRoleDeps {
  return {
    findRoleById: async () => null,
    countStaffAssignedToRole: async () => 0,
    deleteRole: async () => null,
    invalidateAuthorizationCache: async () => undefined,
    logPlatformAction: async () => ({}) as never,
    ...overrides,
  };
}

describe('QA Medium & Low Backend Remediation Unit Tests', () => {
  it('PLT-036: deleteRole blocks system roles and roles still assigned to staff', async () => {
    const roleId = randomUUID();
    const actorId = randomUUID();

    await assert.rejects(
      () =>
        platformStaffService.deleteRole(
          actorId,
          roleId,
          undefined,
          makeDeps({
            findRoleById: async () => ({
              id: roleId,
              key: 'SUPER_ADMIN',
              name: 'Super Admin',
              description: 'Immutable role',
              isSystem: true,
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          }),
        ),
      (err: unknown) => err instanceof AppError && err.status === 403,
    );

    await assert.rejects(
      () =>
        platformStaffService.deleteRole(
          actorId,
          roleId,
          undefined,
          makeDeps({
            findRoleById: async () => ({
              id: roleId,
              key: 'CUSTOM_AUDITOR',
              name: 'Custom Auditor',
              description: 'Editable role',
              isSystem: false,
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
            countStaffAssignedToRole: async () => 2,
          }),
        ),
      (err: unknown) => err instanceof AppError && err.status === 409,
    );
  });

  it('PLT-036: deleteRole deletes unassigned custom roles, invalidates authz cache, and writes audit log', async () => {
    const roleId = randomUUID();
    const actorId = randomUUID();
    let deletedCalled = false;
    let invalidatedCalled = false;
    let loggedAction: string | undefined;

    const result = await platformStaffService.deleteRole(
      actorId,
      roleId,
      'req-123',
      makeDeps({
        findRoleById: async () => ({
          id: roleId,
          key: 'CUSTOM_AUDITOR',
          name: 'Custom Auditor',
          description: 'Editable role',
          isSystem: false,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        countStaffAssignedToRole: async () => 0,
        deleteRole: async () => {
          deletedCalled = true;
          return {
            id: roleId,
            key: 'CUSTOM_AUDITOR',
            name: 'Custom Auditor',
            description: 'Editable role',
            isSystem: false,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        },
        invalidateAuthorizationCache: async () => {
          invalidatedCalled = true;
        },
        logPlatformAction: async (entry) => {
          loggedAction = entry.action;
          return {} as never;
        },
      }),
    );

    assert.deepEqual(result, { deleted: true, id: roleId });
    assert.equal(deletedCalled, true);
    assert.equal(invalidatedCalled, true);
    assert.equal(loggedAction, 'platform_role.deleted');
  });

  it('TEN-014 / PLT-007: calendarTasksQueryDto accepts spanning date-window query parameters', () => {
    const parsed = calendarTasksQueryDto.parse({
      start: '2026-12-01T00:00:00.000Z',
      end: '2026-12-31T23:59:59.999Z',
      status: 'TODO,IN_PROGRESS',
    });
    assert.equal(parsed.start.toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(parsed.end.toISOString(), '2026-12-31T23:59:59.999Z');
    assert.equal(parsed.status, 'TODO,IN_PROGRESS');
  });

  it('TEN-011: globalSearch includes Tasks page when searching "Task" with tasks:read', async () => {
    const result = await globalSearch({ q: 'Task', limit: 10, types: ['pages'] }, undefined, [
      'tasks:read',
    ]);
    assert.equal(
      result.results.some((item) => item.href === '/tasks' && item.title === 'Tasks'),
      true,
    );
  });
});
