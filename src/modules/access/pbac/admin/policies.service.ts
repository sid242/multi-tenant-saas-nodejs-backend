import { Policy } from '@/db/schema/access/policies';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { AppError } from '@/lib/errors';
import {
  evaluateConditionTree,
  evaluatePolicies,
} from '@/modules/access/pbac/engine/pbac.evaluator';
import {
  ActorContext,
  EvaluationResult,
  PolicyConditionTree,
  PolicyEvaluationContext,
} from '@/modules/access/pbac/engine/pbac.types';
import {
  buildTemplateConditionTree,
  normalizePolicyConditions,
} from '@/modules/access/pbac/pbac-conditions';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import {
  arePolicyConditionsValid,
  isValidAction,
} from '@/modules/access/pbac/registry/pbac.registry';
import { arePlatformPolicyConditionsValid } from '@/modules/access/pbac/registry/platform-pbac.registry';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';
import { createAuditLog } from '@/modules/audit/audit.repository';
import * as platformRepo from '@/modules/platform/platform.repository';

import {
  CreatePolicyDto,
  CreatePolicyFromTemplateDto,
  EvaluatePlatformPolicyDto,
  EvaluatePolicyDto,
  isValidPlatformPolicyTarget,
  ListPoliciesQueryDto,
  PolicyTemplateKey,
  UpdatePolicyDto,
} from './policies.dto';
import { policiesRepo } from './policies.repository';

function validatePolicy(
  resource: string,
  action: string,
  conditions: unknown,
): PolicyConditionTree {
  const normalized = normalizePolicyConditions(resource, conditions) as PolicyConditionTree;
  if (!isValidAction(resource, action) || !arePolicyConditionsValid(resource, normalized)) {
    throw AppError.badRequest(
      'Policy contains an invalid action, attribute, operator or condition tree',
    );
  }
  return normalized;
}

async function safeAuditLog(data: {
  tenantId?: string | null;
  action: string;
  actorUserId?: string | null;
  entityId: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await createAuditLog({
    tenantId: data.tenantId ?? null,
    action: data.action,
    entityType: 'policy',
    entityId: data.entityId,
    actorUserId: data.actorUserId ?? null,
    source: 'web',
    result: 'success',
    metadata: data.metadata,
  });
}

/**
 * Service managing PBAC policy CRUD, validation, attachments, and cache invalidation.
 */
export class PoliciesService {
  /**
   * Lists policies.
   */
  async listPolicies(
    tenantId: string,
    filters: ListPoliciesQueryDto,
  ): Promise<{ items: Policy[]; total: number; page: number; limit: number }> {
    return policiesRepo.listPolicies(tenantId, filters);
  }

  /**
   * Retrieves policy by id.
   */
  async getPolicyById(tenantId: string, policyId: string): Promise<Policy> {
    const policy = await policiesRepo.findPolicyById(tenantId, policyId);
    if (!policy) {
      throw AppError.notFound('Policy not found');
    }
    return policy;
  }

  /**
   * Creates policy.
   */
  async createPolicy(tenantId: string, data: CreatePolicyDto, userId?: string): Promise<Policy> {
    const normalizedConditions = validatePolicy(data.resource, data.action, data.conditions);
    const existing = await policiesRepo.findPolicyByName(tenantId, data.name);
    if (existing) {
      throw AppError.conflict(`Policy with name '${data.name}' already exists in this workspace`);
    }

    const created = await policiesRepo.createPolicy(
      tenantId,
      { ...data, conditions: normalizedConditions },
      userId,
    );

    await safeAuditLog({
      tenantId,
      action: 'policy.created',
      actorUserId: userId,
      entityId: created.id,
      metadata: { before: null, after: created },
    });

    return created;
  }

  /**
   * Creates policy from template.
   */
  async createPolicyFromTemplate(
    tenantId: string,
    data: CreatePolicyFromTemplateDto,
    userId?: string,
  ): Promise<Policy> {
    const conditions = buildTemplateConditionTree(data.templateKey, data.resource);
    const name = data.name ?? `${data.templateKey} (${data.resource}:${data.action})`;
    const created = await this.createPolicy(
      tenantId,
      {
        name,
        description: data.description ?? `Generated from ${data.templateKey} template`,
        resource: data.resource,
        action: data.action,
        effect: 'allow',
        conditions,
        isActive: true,
        priority: data.priority,
      },
      userId,
    );

    if (data.roleId) {
      await this.attachPolicyToRole(tenantId, created.id, data.roleId, userId);
    }

    return created;
  }

  /**
   * Updates policy.
   */
  async updatePolicy(
    tenantId: string,
    policyId: string,
    data: UpdatePolicyDto,
    userId?: string,
  ): Promise<Policy> {
    const before = await this.getPolicyById(tenantId, policyId);
    const effectiveResource = data.resource ?? before.resource;
    const normalizedConditions = validatePolicy(
      effectiveResource,
      data.action ?? before.action,
      data.conditions ?? before.conditions,
    );

    if (data.name) {
      const existing = await policiesRepo.findPolicyByName(tenantId, data.name);
      if (existing && existing.id !== policyId) {
        throw AppError.conflict(`Policy with name '${data.name}' already exists in this workspace`);
      }
    }

    const updated = await policiesRepo.updatePolicy(
      tenantId,
      policyId,
      {
        ...data,
        ...(data.conditions !== undefined ? { conditions: normalizedConditions } : {}),
      },
      userId,
    );
    if (!updated) {
      throw AppError.notFound('Policy not found');
    }

    // Invalidate PBAC cache for all roles and groups in this tenant
    await pbacService.invalidateTenantCache(tenantId);

    await safeAuditLog({
      tenantId,
      action: 'policy.updated',
      actorUserId: userId,
      entityId: policyId,
      metadata: { before, after: updated },
    });

    return updated;
  }

  /**
   * Deletes policy.
   */
  async deletePolicy(tenantId: string, policyId: string, userId?: string): Promise<void> {
    const before = await this.getPolicyById(tenantId, policyId);

    const deleted = await policiesRepo.deletePolicy(tenantId, policyId);
    if (!deleted) {
      throw AppError.notFound('Policy not found');
    }

    // Invalidate PBAC cache for all roles and groups in this tenant
    await pbacService.invalidateTenantCache(tenantId);

    await safeAuditLog({
      tenantId,
      action: 'policy.deleted',
      actorUserId: userId,
      entityId: policyId,
      metadata: { before, after: null },
    });
  }

  /**
   * Attaches policy to role.
   */
  async attachPolicyToRole(
    tenantId: string,
    policyId: string,
    roleId: string,
    userId?: string,
  ): Promise<{ message: string }> {
    const policy = await this.getPolicyById(tenantId, policyId);
    const role = await rbacRepo.findRoleById(roleId);
    if (!role) {
      throw AppError.notFound('Role not found');
    }

    if (role.tenantId && role.tenantId !== tenantId) {
      throw AppError.forbidden('Role does not belong to this workspace');
    }

    await policiesRepo.attachPolicyToRole(tenantId, roleId, policy.id);
    await pbacService.invalidateRolePoliciesCache(tenantId, roleId);

    await safeAuditLog({
      tenantId,
      action: 'policy.attached_to_role',
      actorUserId: userId,
      entityId: policyId,
      metadata: { roleId, roleName: role.name },
    });

    return { message: `Policy '${policy.name}' attached to role '${role.name}' successfully` };
  }

  /**
   * Detaches policy from role.
   */
  async detachPolicyFromRole(
    tenantId: string,
    policyId: string,
    roleId: string,
    userId?: string,
  ): Promise<{ message: string }> {
    const policy = await this.getPolicyById(tenantId, policyId);
    const role = await rbacRepo.findRoleById(roleId);
    if (!role) {
      throw AppError.notFound('Role not found');
    }

    await policiesRepo.detachPolicyFromRole(tenantId, roleId, policy.id);
    await pbacService.invalidateRolePoliciesCache(tenantId, roleId);

    await safeAuditLog({
      tenantId,
      action: 'policy.detached_from_role',
      actorUserId: userId,
      entityId: policyId,
      metadata: { roleId, roleName: role.name },
    });

    return { message: `Policy '${policy.name}' detached from role '${role.name}' successfully` };
  }

  /**
   * Retrieves policies for role.
   */
  async getPoliciesForRole(tenantId: string, roleId: string): Promise<Policy[]> {
    const role = await rbacRepo.findRoleById(roleId);
    if (!role) {
      throw AppError.notFound('Role not found');
    }
    return policiesRepo.getPoliciesByRoleId(tenantId, roleId);
  }

  /**
   * Dry-run evaluation endpoint for UI testing panel.
   * Tests policies or candidate conditions without persisting.
   */
  async dryRunEvaluation(tenantId: string, input: EvaluatePolicyDto): Promise<EvaluationResult> {
    const actor: ActorContext = {
      userId: input.actor?.userId ?? 'dry-run-user',
      memberId: input.actor?.memberId ?? 'dry-run-member',
      roleKeys: input.actor?.roleKeys ?? [],
      tenantId,
      departmentId: input.actor?.departmentId ?? null,
      primaryDepartmentId: input.actor?.primaryDepartmentId ?? null,
      departmentIds: input.actor?.departmentIds ?? [],
      shiftId: input.actor?.shiftId ?? null,
      shiftIds: input.actor?.shiftIds ?? [],
      geoIds: input.actor?.geoIds ?? [],
      geoStateIds: input.actor?.geoStateIds ?? [],
      geoDistrictIds: input.actor?.geoDistrictIds ?? [],
      geoLocalityIds: input.actor?.geoLocalityIds ?? [],
      teamMemberIds: input.actor?.teamMemberIds ?? null,
      groupIds: input.actor?.groupIds ?? [],
      groupSlugs: input.actor?.groupSlugs ?? [],
      regionId: input.actor?.regionId ?? null,
      attributes: input.actor?.attributes ?? {},
    };

    const context: PolicyEvaluationContext = {
      actor,
      resource: input.record ?? {},
      env: { currentTime: new Date() },
    };

    // If an ad-hoc condition tree was provided, normalize & test it directly
    if (input.conditions) {
      const normalizedConditions = validatePolicy(input.resource, input.action, input.conditions);
      const matched = evaluateConditionTree(normalizedConditions, context);
      const effect = input.effect ?? 'allow';
      return {
        allowed: matched && effect === 'allow',
        effect: matched ? effect : 'default_deny',
        traces: [
          {
            policyId: input.policyId ?? 'dry-run-adhoc',
            policyName: 'Dry Run Condition Test',
            effect,
            priority: 0,
            matched,
            reason: matched ? 'Condition satisfied' : 'Condition not satisfied',
          },
        ],
      };
    }

    if (input.policyId) {
      const policy = await this.getPolicyById(tenantId, input.policyId);
      const normalized = {
        ...policy,
        conditions: normalizePolicyConditions(policy.resource, policy.conditions),
      };
      return evaluatePolicies([normalized], context);
    }

    if (input.roleId) {
      const policies = await this.getPoliciesForRole(tenantId, input.roleId);
      const filtered = policies
        .filter(
          (p) =>
            (p.resource === input.resource || p.resource === '*') &&
            (p.action === input.action || p.action === '*'),
        )
        .map((p) => ({ ...p, conditions: normalizePolicyConditions(p.resource, p.conditions) }));
      return evaluatePolicies(filtered, context);
    }

    // Default: evaluate all active tenant policies matching resource & action
    const allTenantPolicies = await this.listPolicies(tenantId, {
      resource: input.resource,
      action: input.action,
      isActive: true,
      page: 1,
      limit: 100,
    });
    return evaluatePolicies(
      allTenantPolicies.items.map((p) => ({
        ...p,
        conditions: normalizePolicyConditions(p.resource, p.conditions),
      })),
      context,
    );
  }

  /**
   * Dry-run evaluation endpoint for Platform PBAC testing panel.
   */
  async dryRunPlatformEvaluation(input: EvaluatePlatformPolicyDto): Promise<EvaluationResult> {
    const actor: ActorContext = {
      userId: input.actor?.userId ?? 'dry-run-staff',
      memberId: input.actor?.memberId ?? 'dry-run-staff',
      roleKeys: input.actor?.roleKeys ?? [],
      tenantId: undefined,
      departmentId: input.actor?.departmentId ?? null,
      primaryDepartmentId: input.actor?.primaryDepartmentId ?? null,
      departmentIds: input.actor?.departmentIds ?? [],
      shiftId: input.actor?.shiftId ?? null,
      shiftIds: input.actor?.shiftIds ?? [],
      geoIds: input.actor?.geoIds ?? [],
      geoStateIds: input.actor?.geoStateIds ?? [],
      geoDistrictIds: input.actor?.geoDistrictIds ?? [],
      geoLocalityIds: input.actor?.geoLocalityIds ?? [],
      teamMemberIds: input.actor?.teamMemberIds ?? null,
      groupIds: input.actor?.groupIds ?? [],
      groupSlugs: input.actor?.groupSlugs ?? [],
      regionId: input.actor?.regionId ?? null,
      attributes: input.actor?.attributes ?? {},
    };

    const context: PolicyEvaluationContext = {
      actor,
      resource: input.record ?? {},
      env: { currentTime: new Date() },
    };

    if (input.conditions) {
      if (
        !isValidPlatformPolicyTarget(input.resource, input.action) ||
        !arePlatformPolicyConditionsValid(input.resource, input.conditions)
      ) {
        throw AppError.badRequest(
          'Platform policies require a valid target and supported typed conditions',
        );
      }
      const matched = evaluateConditionTree(input.conditions as PolicyConditionTree, context);
      const effect = input.effect ?? 'allow';
      return {
        allowed: matched && effect === 'allow',
        effect: matched ? effect : 'default_deny',
        traces: [
          {
            policyId: input.policyId ?? 'dry-run-adhoc',
            policyName: 'Dry Run Condition Test',
            effect,
            priority: 0,
            matched,
            reason: matched ? 'Condition satisfied' : 'Condition not satisfied',
          },
        ],
      };
    }

    if (input.policyId) {
      const policy = await this.getPlatformPolicyById(input.policyId);
      return evaluatePolicies([policy], context);
    }

    if (input.roleId) {
      const policies = await this.getPoliciesForPlatformRole(input.roleId);
      const filtered = policies.filter(
        (p) =>
          (p.resource === input.resource || p.resource === '*') &&
          (p.action === input.action || p.action === '*'),
      );
      return evaluatePolicies(filtered, context);
    }

    const allPlatformPolicies = await this.listPlatformPolicies({
      resource: input.resource,
      action: input.action,
      isActive: true,
      page: 1,
      limit: 100,
    });
    return evaluatePolicies(allPlatformPolicies.items, context);
  }

  // ==========================================
  // Platform Policies
  // ==========================================

  /**
   * Lists platform policies.
   */
  async listPlatformPolicies(
    filters: ListPoliciesQueryDto,
  ): Promise<{ items: Policy[]; total: number; page: number; limit: number }> {
    return policiesRepo.listPlatformPolicies(filters);
  }

  /**
   * Retrieves platform policy by id.
   */
  async getPlatformPolicyById(policyId: string): Promise<Policy> {
    const policy = await policiesRepo.findPlatformPolicyById(policyId);
    if (!policy) {
      throw AppError.notFound('Platform policy not found');
    }
    return policy;
  }

  /**
   * Creates platform policy.
   */
  async createPlatformPolicy(data: CreatePolicyDto, staffId?: string): Promise<Policy> {
    if (
      !isValidPlatformPolicyTarget(data.resource, data.action) ||
      !arePlatformPolicyConditionsValid(data.resource, data.conditions)
    ) {
      throw AppError.badRequest(
        'Platform policies require a valid target and supported typed conditions',
      );
    }
    const existing = await policiesRepo.findPlatformPolicyByName(data.name);
    if (existing) {
      throw AppError.conflict(`Platform policy with name '${data.name}' already exists`);
    }

    const created = await policiesRepo.createPlatformPolicy(data, staffId);
    await platformRepo.logPlatformAction({
      actorStaffId: staffId ?? 'system',
      action: 'platform.policy.created',
      targetType: 'Policy',
      targetId: created.id,
      metadata: { name: created.name, resource: created.resource, action: created.action },
    });
    return created;
  }

  /**
   * Updates platform policy.
   */
  async updatePlatformPolicy(
    policyId: string,
    data: UpdatePolicyDto,
    staffId?: string,
  ): Promise<Policy> {
    const before = await this.getPlatformPolicyById(policyId);
    const conditions = data.conditions ?? before.conditions;
    if (
      !isValidPlatformPolicyTarget(
        data.resource ?? before.resource,
        data.action ?? before.action,
      ) ||
      !arePlatformPolicyConditionsValid(data.resource ?? before.resource, conditions)
    ) {
      throw AppError.badRequest(
        'Platform policies require a valid target and supported typed conditions',
      );
    }

    if (data.name) {
      const existing = await policiesRepo.findPlatformPolicyByName(data.name);
      if (existing && existing.id !== policyId) {
        throw AppError.conflict(`Platform policy with name '${data.name}' already exists`);
      }
    }

    const updated = await policiesRepo.updatePlatformPolicy(policyId, data);
    if (!updated) {
      throw AppError.notFound('Platform policy not found');
    }
    await invalidateAuthorizationCache();
    await platformRepo.logPlatformAction({
      actorStaffId: staffId ?? 'system',
      action: 'platform.policy.updated',
      targetType: 'Policy',
      targetId: updated.id,
      metadata: { name: updated.name, changes: Object.keys(data) },
    });

    return updated;
  }

  /**
   * Deletes platform policy.
   */
  async deletePlatformPolicy(policyId: string, staffId?: string): Promise<void> {
    const existing = await this.getPlatformPolicyById(policyId);

    const deleted = await policiesRepo.deletePlatformPolicy(policyId);
    if (!deleted) {
      throw AppError.notFound('Platform policy not found');
    }
    await invalidateAuthorizationCache();
    await platformRepo.logPlatformAction({
      actorStaffId: staffId ?? 'system',
      action: 'platform.policy.deleted',
      targetType: 'Policy',
      targetId: policyId,
      metadata: { name: existing.name },
    });
  }

  /**
   * Attaches policy to platform role.
   */
  async attachPolicyToPlatformRole(
    policyId: string,
    roleId: string,
    staffId?: string,
  ): Promise<{ message: string }> {
    const policy = await this.getPlatformPolicyById(policyId);
    await policiesRepo.attachPolicyToPlatformRole(roleId, policy.id);
    await platformRepo.logPlatformAction({
      actorStaffId: staffId ?? 'system',
      action: 'platform.policy.attached',
      targetType: 'Policy',
      targetId: policy.id,
      metadata: { roleId, policyName: policy.name },
    });

    return { message: `Policy '${policy.name}' attached to platform role successfully` };
  }

  /**
   * Detaches policy from platform role.
   */
  async detachPolicyFromPlatformRole(
    policyId: string,
    roleId: string,
    staffId?: string,
  ): Promise<{ message: string }> {
    const policy = await this.getPlatformPolicyById(policyId);
    await policiesRepo.detachPolicyFromPlatformRole(roleId, policy.id);
    await platformRepo.logPlatformAction({
      actorStaffId: staffId ?? 'system',
      action: 'platform.policy.detached',
      targetType: 'Policy',
      targetId: policy.id,
      metadata: { roleId, policyName: policy.name },
    });

    return { message: `Policy '${policy.name}' detached from platform role successfully` };
  }

  /**
   * Retrieves policies for platform role.
   */
  async getPoliciesForPlatformRole(roleId: string): Promise<Policy[]> {
    return policiesRepo.getPoliciesByPlatformRoleId(roleId);
  }
}

export const policiesService = new PoliciesService();
