import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  createPolicyDto,
  evaluatePlatformPolicyDto,
  evaluatePolicyDto,
} from '@/modules/access/pbac/admin/policies.dto';
import { evaluateConditionTree } from '@/modules/access/pbac/engine/pbac.evaluator';
import { normalizePolicyConditions } from '@/modules/access/pbac/pbac-conditions';
import { arePolicyConditionsValid } from '@/modules/access/pbac/registry/pbac.registry';
import { arePlatformPolicyConditionsValid } from '@/modules/access/pbac/registry/platform-pbac.registry';
import { computeAuditRowHash } from '@/modules/audit/audit.crypto';
import { listUsersQueryDto } from '@/modules/identity/users/users.dto';
import {
  PLATFORM_PERMISSIONS,
  SYSTEM_PLATFORM_ROLES,
} from '@/modules/platform/platform.permissions';

describe('QA Critical & High Backend Remediation Unit Tests', () => {
  it('PLT-001: listUsersQueryDto retains search, q, and status filters', () => {
    const parsed = listUsersQueryDto.parse({
      page: '2',
      limit: '10',
      search: 'kavita',
      status: 'SUSPENDED',
    });
    assert.equal(parsed.page, 2);
    assert.equal(parsed.limit, 10);
    assert.equal(parsed.search, 'kavita');
    assert.equal(parsed.status, 'SUSPENDED');

    const withQ = listUsersQueryDto.parse({ q: 'durgesh', status: 'ALL' });
    assert.equal(withQ.q, 'durgesh');
    assert.equal(withQ.status, 'ALL');
  });

  it('PLT-043: Customer Support Staff role excludes platform_audit:read', () => {
    const supportPerms = SYSTEM_PLATFORM_ROLES.SUPPORT_STAFF.permissions as readonly string[];
    assert.equal(supportPerms.includes(PLATFORM_PERMISSIONS.AUDIT_READ), false);
  });

  it('TEN-005 / TEN-009: legacy { scope: "department" } policy condition validates, normalizes, and evaluates cleanly', () => {
    const dto = evaluatePolicyDto.parse({
      resource: 'leads',
      action: 'read',
      effect: 'allow',
      conditions: { scope: 'department' },
      record: { departmentScopeId: 'dept-1' },
      actor: { memberId: 'm-1', departmentIds: ['dept-1'] },
    });
    assert.deepEqual(dto.conditions, { scope: 'department' });

    const created = createPolicyDto.parse({
      name: 'Department Scoped Leads',
      resource: 'leads',
      action: 'read',
      effect: 'allow',
      conditions: { scope: 'department' },
    });
    const normalized = normalizePolicyConditions(created.resource, created.conditions);
    assert.equal(arePolicyConditionsValid('leads', normalized), true);

    const matched = evaluateConditionTree(normalized, {
      actor: { userId: 'u-1', memberId: 'm-1', roleKeys: [], departmentIds: ['dept-1'] },
      resource: { departmentScopeId: 'dept-1' },
      env: { currentTime: new Date() },
    });
    assert.equal(matched, true);

    const denied = evaluateConditionTree(normalized, {
      actor: { userId: 'u-1', memberId: 'm-1', roleKeys: [], departmentIds: ['dept-2'] },
      resource: { departmentScopeId: 'dept-1' },
      env: { currentTime: new Date() },
    });
    assert.equal(denied, false);
  });

  it('PLT-004: evaluatePlatformPolicyDto validates platform policy conditions for dry-run', () => {
    const dto = evaluatePlatformPolicyDto.parse({
      resource: 'tenants',
      action: 'suspend',
      effect: 'deny',
      conditions: {
        attribute: 'resource.plan',
        operator: '$eq',
        value: 'ENTERPRISE',
      },
      record: { plan: 'ENTERPRISE' },
    });
    assert.equal(arePlatformPolicyConditionsValid(dto.resource, dto.conditions), true);
  });

  it('TEN-001: computeAuditRowHash produces identical digest whether default fields are omitted or explicit DB defaults', () => {
    const ts = new Date('2026-12-16T10:15:30.123Z');
    const prevHash = null;
    const omittedHash = computeAuditRowHash(prevHash, {
      tenantId: 't-1',
      action: 'policy.updated',
      entityType: 'policy',
      entityId: 'p-1',
      createdAt: ts,
    });
    const explicitHash = computeAuditRowHash(prevHash, {
      tenantId: 't-1',
      action: 'policy.updated',
      actorUserId: null,
      actorEmail: null,
      actorType: 'USER',
      source: 'DIRECT',
      result: 'SUCCESS',
      entityType: 'policy',
      entityId: 'p-1',
      createdAt: ts,
    });
    assert.equal(omittedHash, explicitHash);
  });
});
