import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';

import { AppError } from '@/lib/errors';
import { computeAuditRowHash, GENESIS_HASH } from '@/modules/audit/audit.crypto';
import {
  listPlatformInvoicesQueryDto,
  listPlatformPaymentsQueryDto,
} from '@/modules/billing/billing.dto';
import * as platformStaffService from '@/modules/platform/identity/platform-staff.service';
import { queryPlatformAuditLogsDto } from '@/modules/platform/platform.dto';
import {
  PLATFORM_PERMISSIONS,
  SYSTEM_PLATFORM_ROLES,
} from '@/modules/platform/platform.permissions';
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

  it('PLT-044: Customer Support Staff role excludes system_health:read and platform_audit:read', () => {
    const perms = SYSTEM_PLATFORM_ROLES.SUPPORT_STAFF.permissions as readonly string[];
    assert.equal(perms.includes(PLATFORM_PERMISSIONS.HEALTH_READ), false);
    assert.equal(perms.includes(PLATFORM_PERMISSIONS.AUDIT_READ), false);
  });

  it('PLT-038: queryPlatformAuditLogsDto supports search and date-only range inputs + hash chaining', () => {
    const parsed = queryPlatformAuditLogsDto.parse({
      search: 'acme',
      targetType: 'tenant',
      startDate: '2026-12-01',
      endDate: '2026-12-18',
    });
    assert.equal(parsed.search, 'acme');
    assert.equal(parsed.targetType, 'tenant');
    assert.equal(parsed.startDate, '2026-12-01');
    assert.equal(parsed.endDate, '2026-12-18');

    const h1 = computeAuditRowHash(GENESIS_HASH, {
      tenantId: null,
      action: 'tenant.suspended',
      actorUserId: 'staff-1',
      actorEmail: 'admin@example.com',
      actorType: 'PLATFORM_STAFF',
      source: 'PLATFORM',
      result: 'SUCCESS',
      entityType: 'tenant',
      entityId: 'tenant-1',
      createdAt: new Date('2026-12-18T00:00:00.000Z'),
    });
    const h2 = computeAuditRowHash(h1, {
      tenantId: null,
      action: 'tenant.activated',
      actorUserId: 'staff-1',
      actorEmail: 'admin@example.com',
      actorType: 'PLATFORM_STAFF',
      source: 'PLATFORM',
      result: 'SUCCESS',
      entityType: 'tenant',
      entityId: 'tenant-1',
      createdAt: new Date('2026-12-18T01:00:00.000Z'),
    });
    assert.notEqual(h1, h2);
    assert.equal(h2.length, 64);
  });

  it('PLT-017: billing query DTOs parse search and status filters', () => {
    const paymentsQuery = listPlatformPaymentsQueryDto.parse({
      search: 'pay_123',
      status: 'PAID',
    });
    assert.equal(paymentsQuery.search, 'pay_123');
    assert.equal(paymentsQuery.status, 'PAID');

    const invoicesQuery = listPlatformInvoicesQueryDto.parse({
      search: 'INV-001',
      status: 'PAID',
    });
    assert.equal(invoicesQuery.search, 'INV-001');
    assert.equal(invoicesQuery.status, 'PAID');
  });
});
