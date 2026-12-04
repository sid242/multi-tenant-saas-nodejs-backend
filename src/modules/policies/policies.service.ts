import { logger } from '@/config/logger';
import { Policy } from '@/db/schema/access/policies';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { AppError } from '@/lib/errors';
import { createAuditLog } from '@/modules/audit/audit.repository';
import { evaluateConditionTree, evaluatePolicies } from '@/modules/pbac/pbac.evaluator';
import { arePolicyConditionsValid, isValidAction } from '@/modules/pbac/pbac.registry';
import { pbacService } from '@/modules/pbac/pbac.service';
import {
  ActorContext,
  EvaluationResult,
  PolicyConditionTree,
  PolicyEvaluationContext,
} from '@/modules/pbac/pbac.types';
import { rbacRepo } from '@/modules/rbac/rbac.repository';

import {
  CreatePolicyDto,
  CreatePolicyFromTemplateDto,
  EvaluatePolicyDto,
  ListPoliciesQueryDto,
  PolicyTemplateKey,
  UpdatePolicyDto,
} from './policies.dto';
import { policiesRepo } from './policies.repository';

function validatePolicy(resource: string, action: string, conditions: unknown): void {
  if (!isValidAction(resource, action) || !arePolicyConditionsValid(resource, conditions)) {
    throw AppError.badRequest(
      'Policy contains an invalid action, attribute, operator or condition tree',
    );
  }
}

async function safeAuditLog(data: {
  tenantId?: string | null;
  action: string;
  actorUserId?: string | null;
  entityId: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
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
  } catch (err) {
    logger.warn(
      {
        error: err,
        action: data.action,
      },
      'Failed to record audit log for policy operation',
    );
  }
}

function buildTemplateConditionTree(
  templateKey: PolicyTemplateKey,
  resource: string,
): PolicyConditionTree {
  const entityType = resource === 'leads' ? 'Lead' : resource;
  const ownAttrByResource: Record<string, string> = {
    activity: 'resource.actorMemberId',
    members: 'resource.id',
    invitations: 'resource.invitedByMemberId',
    onboarding: 'resource.updatedByMemberId',
  };
  const ownAttr = ownAttrByResource[resource] ?? 'resource.createdByMemberId';
  const ownCond = {
    attribute: ownAttr,
    operator: '$eq' as const,
    value: 'actor.memberId',
  };
  const assignedCond = {
    any: [
      {
        attribute: 'resource.assignedMemberId',
        operator: '$eq' as const,
        value: 'actor.memberId',
      },
      {
        attribute: 'resource.id',
        operator: '$assignedTo' as const,
        value: entityType,
      },
    ],
  };
  const deptCond = {
    attribute:
      resource === 'leads'
        ? 'resource.departmentScopeId'
        : resource === 'members'
          ? 'resource.primaryDepartmentId'
          : 'resource.departmentId',
    operator: '$in' as const,
    value: 'actor.departmentIds',
  };
  const shiftCond = {
    attribute: 'resource.shiftId',
    operator: '$in' as const,
    value: 'actor.shiftIds',
  };

  switch (templateKey) {
    case 'OWN':
      return ownCond;
    case 'ASSIGNED':
      return assignedCond;
    case 'OWN_OR_ASSIGNED':
      return { any: [ownCond, assignedCond] };
    case 'TEAM':
      if (
        [
          'files',
          'groups',
          'addresses',
          'reports',
          'email-templates',
          'email-delivery-logs',
          'email-suppressions',
          'api-keys',
          'webhooks',
          'support-tickets',
          'chat',
          'members',
          'invitations',
          'policies',
          'whatsapp-templates',
          'whatsapp-campaigns',
          'whatsapp-accounts',
          'whatsapp-contacts',
          'activity',
        ].includes(resource)
      )
        return {
          attribute: ownAttr,
          operator: '$in',
          value: 'actor.teamMemberIds',
        };
      return {
        attribute: 'resource.assignedMemberId',
        operator: '$inTeamOf',
        value: 'actor.memberId',
      };
    case 'DEPARTMENT':
      return deptCond;
    case 'SHIFT':
      return shiftCond;
    case 'GEO':
      if (['leads', 'addresses'].includes(resource))
        return {
          any: ['stateGeoId', 'districtGeoId', 'localityGeoId'].map((key) => ({
            attribute: `resource.${key}`,
            operator: '$in' as const,
            value: 'actor.geoIds',
          })),
        };
      return {
        attribute: 'resource.regionId',
        operator: '$in',
        value: 'actor.geoIds',
      };
    case 'DEPARTMENT_AND_SHIFT':
      return { all: [deptCond, shiftCond] };
    case 'ALL':
      if (resource === 'roles') return { always: true };
      return {
        attribute: 'resource.tenantId',
        operator: '$eq',
        value: 'actor.tenantId',
      };
  }
}

/**
 * Service managing PBAC policy CRUD, validation, attachments, and cache invalidation.
 */
export class PoliciesService {
  /**
   * Lists policies.
   * @param tenantId - Input parameter.
   * @param filters - Input parameter.
   */
  async listPolicies(
    tenantId: string,
    filters: ListPoliciesQueryDto,
  ): Promise<{ items: Policy[]; total: number; page: number; limit: number }> {
    return policiesRepo.listPolicies(tenantId, filters);
  }

  /**
   * Retrieves policy by id.
   * @param tenantId - Input parameter.
   * @param policyId - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param data - Input parameter.
   * @param userId - Input parameter.
   */
  async createPolicy(tenantId: string, data: CreatePolicyDto, userId?: string): Promise<Policy> {
    validatePolicy(data.resource, data.action, data.conditions);
    const existing = await policiesRepo.findPolicyByName(tenantId, data.name);
    if (existing) {
      throw AppError.conflict(`Policy with name '${data.name}' already exists in this workspace`);
    }

    const created = await policiesRepo.createPolicy(tenantId, data, userId);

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
   * @param tenantId - Input parameter.
   * @param data - Input parameter.
   * @param userId - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param policyId - Input parameter.
   * @param data - Input parameter.
   * @param userId - Input parameter.
   */
  async updatePolicy(
    tenantId: string,
    policyId: string,
    data: UpdatePolicyDto,
    userId?: string,
  ): Promise<Policy> {
    const before = await this.getPolicyById(tenantId, policyId);
    validatePolicy(
      data.resource ?? before.resource,
      data.action ?? before.action,
      data.conditions ?? before.conditions,
    );

    if (data.name) {
      const existing = await policiesRepo.findPolicyByName(tenantId, data.name);
      if (existing && existing.id !== policyId) {
        throw AppError.conflict(`Policy with name '${data.name}' already exists in this workspace`);
      }
    }

    const updated = await policiesRepo.updatePolicy(tenantId, policyId, data, userId);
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
   * @param tenantId - Input parameter.
   * @param policyId - Input parameter.
   * @param userId - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param policyId - Input parameter.
   * @param roleId - Input parameter.
   * @param userId - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param policyId - Input parameter.
   * @param roleId - Input parameter.
   * @param userId - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param roleId - Input parameter.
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
      departmentId: input.actor?.departmentId ?? null,
      regionId: input.actor?.regionId ?? null,
      attributes: input.actor?.attributes ?? {},
    };

    const context: PolicyEvaluationContext = {
      actor,
      resource: input.record ?? {},
      env: { currentTime: new Date() },
    };

    // If an ad-hoc condition tree was provided, test it directly
    if (input.conditions) {
      const matched = evaluateConditionTree(input.conditions as PolicyConditionTree, context);
      return {
        allowed: matched,
        effect: matched ? 'allow' : 'deny',
        traces: [
          {
            policyId: input.policyId ?? 'dry-run-adhoc',
            policyName: 'Dry Run Condition Test',
            effect: 'allow',
            priority: 0,
            matched,
            reason: matched ? 'Condition satisfied' : 'Condition not satisfied',
          },
        ],
      };
    }

    if (input.policyId) {
      const policy = await this.getPolicyById(tenantId, input.policyId);
      return evaluatePolicies([policy], context);
    }

    if (input.roleId) {
      const policies = await this.getPoliciesForRole(tenantId, input.roleId);
      const filtered = policies.filter(
        (p) =>
          (p.resource === input.resource || p.resource === '*') &&
          (p.action === input.action || p.action === '*'),
      );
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
    return evaluatePolicies(allTenantPolicies.items, context);
  }

  // ==========================================
  // Platform Policies
  // ==========================================

  /**
   * Lists platform policies.
   * @param filters - Input parameter.
   */
  async listPlatformPolicies(
    filters: ListPoliciesQueryDto,
  ): Promise<{ items: Policy[]; total: number; page: number; limit: number }> {
    return policiesRepo.listPlatformPolicies(filters);
  }

  /**
   * Retrieves platform policy by id.
   * @param policyId - Input parameter.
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
   * @param data - Input parameter.
   * @param staffId - Input parameter.
   */
  async createPlatformPolicy(data: CreatePolicyDto, staffId?: string): Promise<Policy> {
    validatePolicy(data.resource, data.action, data.conditions);
    const existing = await policiesRepo.findPlatformPolicyByName(data.name);
    if (existing) {
      throw AppError.conflict(`Platform policy with name '${data.name}' already exists`);
    }

    return policiesRepo.createPlatformPolicy(data, staffId);
  }

  /**
   * Updates platform policy.
   * @param policyId - Input parameter.
   * @param data - Input parameter.
   */
  async updatePlatformPolicy(
    policyId: string,
    data: UpdatePolicyDto,
    _staffId?: string,
  ): Promise<Policy> {
    const before = await this.getPlatformPolicyById(policyId);
    validatePolicy(
      data.resource ?? before.resource,
      data.action ?? before.action,
      data.conditions ?? before.conditions,
    );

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

    return updated;
  }

  /**
   * Deletes platform policy.
   * @param policyId - Input parameter.
   */
  async deletePlatformPolicy(policyId: string): Promise<void> {
    await this.getPlatformPolicyById(policyId);

    const deleted = await policiesRepo.deletePlatformPolicy(policyId);
    if (!deleted) {
      throw AppError.notFound('Platform policy not found');
    }
    await invalidateAuthorizationCache();
  }

  /**
   * Attaches policy to platform role.
   * @param policyId - Input parameter.
   * @param roleId - Input parameter.
   */
  async attachPolicyToPlatformRole(policyId: string, roleId: string): Promise<{ message: string }> {
    const policy = await this.getPlatformPolicyById(policyId);
    await policiesRepo.attachPolicyToPlatformRole(roleId, policy.id);

    return { message: `Policy '${policy.name}' attached to platform role successfully` };
  }

  /**
   * Detaches policy from platform role.
   * @param policyId - Input parameter.
   * @param roleId - Input parameter.
   */
  async detachPolicyFromPlatformRole(
    policyId: string,
    roleId: string,
  ): Promise<{ message: string }> {
    const policy = await this.getPlatformPolicyById(policyId);
    await policiesRepo.detachPolicyFromPlatformRole(roleId, policy.id);

    return { message: `Policy '${policy.name}' detached from platform role successfully` };
  }

  /**
   * Retrieves policies for platform role.
   * @param roleId - Input parameter.
   */
  async getPoliciesForPlatformRole(roleId: string): Promise<Policy[]> {
    return policiesRepo.getPoliciesByPlatformRoleId(roleId);
  }
}

export const policiesService = new PoliciesService();
