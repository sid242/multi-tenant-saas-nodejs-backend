import { eq } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

import { Database } from '@/config/db';
import { leads } from '@/db/schema/crm/leads';
import { tenantDb } from '@/db/tenancy/context';
import { validateOrgScope } from '@/db/tenancy/org-scope';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import {
  enforceProposedResource,
  resourceRequest,
} from '@/modules/access/pbac/context/pbac.resource-scope';
import { ActorContext, type CompiledScope } from '@/modules/access/pbac/engine/pbac.types';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import * as geoRepo from '@/modules/geo/geo.repository';
import {
  assignEntity,
  unassignAllForEntity,
  unassignEntity,
} from '@/modules/organization/assignments/assignments.service';

import { BulkLeadStatusDto, CreateLeadDto, ListLeadsQueryDto, UpdateLeadDto } from './leads.dto';
import { leadCreateResource, normalizeLeadResource } from './leads.policy';
import { leadsRepo, type LeadWithValueMinor } from './leads.repository';

function requireLeadMutationPermission(permission: string): void {
  const req = resourceRequest();
  if (req && !req.permissions?.includes('*') && !req.permissions?.includes(permission))
    throw AppError.forbidden(`Missing required permission: ${permission}`);
}

async function runLeadMutation<T>(
  tenantId: string,
  targetDb: Database | undefined,
  fn: (exec: Database) => Promise<T>,
): Promise<T> {
  if (targetDb) return fn(targetDb);
  return withTenantTransaction(tenantId, async (tx) => fn(tx as unknown as Database));
}

async function syncLeadAssignment(
  tenantId: string,
  leadId: string,
  previousAssigneeId: string | null | undefined,
  nextAssigneeId: string | null | undefined,
  actorMemberId: string | null | undefined,
  exec: Database,
): Promise<void> {
  if (previousAssigneeId && previousAssigneeId !== nextAssigneeId) {
    await unassignEntity(tenantId, 'Lead', leadId, previousAssigneeId, exec);
  }
  if (nextAssigneeId && nextAssigneeId !== previousAssigneeId) {
    await assignEntity(tenantId, 'Lead', leadId, nextAssigneeId, actorMemberId ?? null, exec);
  }
}

/**
 * Business service for tenant-scoped CRM lead lifecycle operations and PBAC scope enforcement.
 */
export class LeadsService {
  /**
   * Lists leads.
   */
  async listLeads(
    tenantId: string,
    filters: ListLeadsQueryDto,
    actorContext?: ActorContext,
    roleIds?: string[],
    isOwnerOrSupport: boolean = false,
    isSupportSession: boolean = false,
    supportSessionScope?: string,
    targetDb?: Database,
    appliedScope?: CompiledScope,
  ): Promise<{ items: LeadWithValueMinor[]; total: number; page: number; limit: number }> {
    let pbacScopeClause = undefined;

    // Apply fine-grained PBAC scope compilation for non-owner actors
    if (!isOwnerOrSupport) {
      const hasRoles = Boolean(roleIds && roleIds.length > 0);
      const hasGroups = Boolean(actorContext?.groupIds && actorContext.groupIds.length > 0);

      // Default deny for non-owner actors without roles/groups or context
      if (!actorContext || (!hasRoles && !hasGroups)) {
        return {
          items: [],
          total: 0,
          page: filters?.page ?? 1,
          limit: filters?.limit ?? 20,
        };
      }

      const compiledScope =
        appliedScope ??
        (await pbacService.compileQueryScope(
          tenantId,
          roleIds ?? [],
          'leads',
          'read',
          leads as unknown as Record<string, PgColumn>,
          actorContext,
        ));

      // If actor has unconditional deny or no allows match
      if (
        compiledScope.hasDenyAll ||
        (!compiledScope.hasUnconditionalAllow && !compiledScope.sqlClause)
      ) {
        return {
          items: [],
          total: 0,
          page: filters?.page ?? 1,
          limit: filters?.limit ?? 20,
        };
      }

      pbacScopeClause = compiledScope.sqlClause;
    } else if (isSupportSession && supportSessionScope !== 'FULL_ADMIN') {
      // Support sessions without FULL_ADMIN cannot view confidential leads
      pbacScopeClause = eq(leads.isConfidential, false);
    }

    return leadsRepo.listLeads(tenantId, filters, pbacScopeClause, targetDb);
  }

  /**
   * Retrieves lead by id.
   */
  async getLeadById(
    tenantId: string,
    leadId: string,
    targetDb?: Database,
  ): Promise<LeadWithValueMinor> {
    const lead = await leadsRepo.findLeadById(tenantId, leadId, targetDb);
    if (!lead) {
      throw AppError.notFound('Lead not found');
    }
    return lead;
  }

  /**
   * Creates lead.
   */
  async createLead(
    tenantId: string,
    data: CreateLeadDto,
    userId?: string,
    targetDb?: Database,
  ): Promise<LeadWithValueMinor> {
    if (
      data.assignedMemberId &&
      !(await leadsRepo.isActiveMember(tenantId, data.assignedMemberId, targetDb))
    ) {
      throw AppError.badRequest('Invalid assigned member');
    }
    const executor = targetDb ?? tenantDb();
    const proposed = await leadCreateResource(tenantId, data, userId, executor);
    await validateOrgScope(
      tenantId,
      { departmentId: proposed.departmentScopeId, shiftId: proposed.shiftId },
      executor,
    );
    await geoRepo.validateGeoHierarchy({
      countryGeoId: data.countryGeoId,
      stateGeoId: data.stateGeoId,
      districtGeoId: data.districtGeoId,
      localityGeoId: data.localityGeoId,
    });
    await enforceProposedResource('leads', normalizeLeadResource(proposed));
    return runLeadMutation(tenantId, targetDb, async (exec) => {
      const created = await leadsRepo.createLead(tenantId, proposed, userId, exec);
      if (created.assignedMemberId) {
        await syncLeadAssignment(
          tenantId,
          created.id,
          null,
          created.assignedMemberId,
          created.createdByMemberId,
          exec,
        );
      }
      return created;
    });
  }

  /**
   * Updates lead.
   */
  async updateLead(
    tenantId: string,
    leadId: string,
    data: UpdateLeadDto,
    userId?: string,
    actorContext?: ActorContext,
    roleIds?: string[],
    isOwnerOrSupport: boolean = false,
    targetDb?: Database,
  ): Promise<LeadWithValueMinor> {
    const hasRolesOrGroups = Boolean(
      (roleIds && roleIds.length > 0) ||
      (actorContext?.groupIds && actorContext.groupIds.length > 0),
    );
    if (!isOwnerOrSupport && (!actorContext || !hasRolesOrGroups))
      throw AppError.forbidden('Policy actor context is required to update a lead');
    const existing = await this.getLeadById(tenantId, leadId, targetDb);
    if (!isOwnerOrSupport && actorContext && hasRolesOrGroups) {
      const effectiveRoleIds = roleIds ?? [];
      const currentAccess = await pbacService.evaluateAccess(
        tenantId,
        effectiveRoleIds,
        'leads',
        'update',
        {
          actor: actorContext,
          resource: normalizeLeadResource(existing),
          env: { currentTime: new Date() },
        },
      );
      if (!currentAccess.allowed) throw AppError.forbidden('Access denied by workspace policy');
      // 1. Separate sensitive action checks
      const isReassigning =
        data.assignedMemberId !== undefined && data.assignedMemberId !== existing.assignedMemberId;
      const isChangingConfidential =
        data.isConfidential !== undefined && data.isConfidential !== existing.isConfidential;

      if (isReassigning) {
        requireLeadMutationPermission('leads:reassign');
        const reassignEval = await pbacService.evaluateAccess(
          tenantId,
          effectiveRoleIds,
          'leads',
          'reassign',
          {
            actor: actorContext,
            resource: normalizeLeadResource(existing),
            env: { currentTime: new Date() },
          },
        );
        if (!reassignEval.allowed) {
          throw AppError.forbidden('Access denied: not authorized to reassign lead', {
            action: 'leads:reassign',
          });
        }
      }

      if (isChangingConfidential) {
        requireLeadMutationPermission('leads:set_confidential');
        const confEval = await pbacService.evaluateAccess(
          tenantId,
          effectiveRoleIds,
          'leads',
          'set_confidential',
          {
            actor: actorContext,
            resource: normalizeLeadResource(existing),
            env: { currentTime: new Date() },
          },
        );
        if (!confEval.allowed) {
          throw AppError.forbidden(
            'Access denied: not authorized to change confidentiality of lead',
            {
              action: 'leads:set_confidential',
            },
          );
        }
      }

      // 2. Evaluate policy on merged proposed state (both existing and proposed must be allowed)
      const mergedProposed = {
        ...existing,
        ...data,
      };

      const proposedEval = await pbacService.evaluateAccess(
        tenantId,
        effectiveRoleIds,
        'leads',
        'update',
        {
          actor: actorContext,
          resource: normalizeLeadResource(mergedProposed),
          env: { currentTime: new Date() },
        },
      );

      if (!proposedEval.allowed) {
        throw AppError.forbidden('Access denied: proposed update violates workspace policy', {
          action: 'leads:update',
        });
      }
    }

    if (
      data.assignedMemberId &&
      !(await leadsRepo.isActiveMember(tenantId, data.assignedMemberId, targetDb))
    ) {
      throw AppError.badRequest('Invalid assigned member');
    }
    await validateOrgScope(
      tenantId,
      { departmentId: data.departmentScopeId, shiftId: data.shiftId },
      targetDb ?? tenantDb(),
    );
    await geoRepo.validateGeoHierarchy({
      countryGeoId: data.countryGeoId !== undefined ? data.countryGeoId : existing.countryGeoId,
      stateGeoId: data.stateGeoId !== undefined ? data.stateGeoId : existing.stateGeoId,
      districtGeoId: data.districtGeoId !== undefined ? data.districtGeoId : existing.districtGeoId,
      localityGeoId: data.localityGeoId !== undefined ? data.localityGeoId : existing.localityGeoId,
    });
    return runLeadMutation(tenantId, targetDb, async (exec) => {
      const updated = await leadsRepo.updateLead(tenantId, leadId, data, userId, exec);
      if (!updated) {
        if (data.expectedVersion !== undefined)
          throw AppError.conflict('Lead was modified; reload before saving');
        throw AppError.notFound('Lead not found');
      }
      if (data.assignedMemberId !== undefined) {
        await syncLeadAssignment(
          tenantId,
          leadId,
          existing.assignedMemberId,
          updated.assignedMemberId,
          updated.updatedByMemberId,
          exec,
        );
      }
      return updated;
    });
  }

  /**
   * Deletes lead.
   */
  async deleteLead(tenantId: string, leadId: string, targetDb?: Database): Promise<void> {
    await this.getLeadById(tenantId, leadId, targetDb);

    await runLeadMutation(tenantId, targetDb, async (exec) => {
      const deleted = await leadsRepo.deleteLead(tenantId, leadId, exec);
      if (!deleted) {
        throw AppError.notFound('Lead not found');
      }
      await unassignAllForEntity(tenantId, 'Lead', leadId, exec);
    });
  }

  /**
   * Batch updates status across selected leads with per-record PBAC checks.
   */
  async bulkUpdateLeadStatus(
    tenantId: string,
    dto: BulkLeadStatusDto,
    userId?: string,
    actorContext?: ActorContext,
    roleIds?: string[],
    isOwnerOrSupport: boolean = false,
    targetDb?: Database,
  ): Promise<{ results: Array<{ leadId: string; success: boolean; error?: string }> }> {
    const results: Array<{ leadId: string; success: boolean; error?: string }> = [];
    for (const leadId of Array.from(new Set(dto.leadIds))) {
      try {
        await this.updateLead(
          tenantId,
          leadId,
          { status: dto.status },
          userId,
          actorContext,
          roleIds,
          isOwnerOrSupport,
          targetDb,
        );
        results.push({ leadId, success: true });
      } catch (err: unknown) {
        results.push({
          leadId,
          success: false,
          error: err instanceof Error ? err.message : 'Failed to update lead',
        });
      }
    }
    return { results };
  }

  /**
   * Batch deletes selected leads with per-record PBAC checks.
   */
  async bulkDeleteLeads(
    tenantId: string,
    leadIds: string[],
    actorContext?: ActorContext,
    roleIds?: string[],
    isOwnerOrSupport: boolean = false,
    targetDb?: Database,
  ): Promise<{ results: Array<{ leadId: string; success: boolean; error?: string }> }> {
    const hasRolesOrGroups = Boolean(
      (roleIds && roleIds.length > 0) ||
      (actorContext?.groupIds && actorContext.groupIds.length > 0),
    );
    if (!isOwnerOrSupport && (!actorContext || !hasRolesOrGroups)) {
      throw AppError.forbidden('Policy actor context is required to delete a lead');
    }

    const effectiveRoleIds = roleIds ?? [];
    const results: Array<{ leadId: string; success: boolean; error?: string }> = [];
    for (const leadId of Array.from(new Set(leadIds))) {
      try {
        const existing = await this.getLeadById(tenantId, leadId, targetDb);
        if (!isOwnerOrSupport && actorContext) {
          const deleteEval = await pbacService.evaluateAccess(
            tenantId,
            effectiveRoleIds,
            'leads',
            'delete',
            {
              actor: actorContext,
              resource: normalizeLeadResource(existing),
              env: { currentTime: new Date() },
            },
          );
          if (!deleteEval.allowed) {
            throw AppError.forbidden('Access denied by workspace policy');
          }
        }
        await this.deleteLead(tenantId, leadId, targetDb);
        results.push({ leadId, success: true });
      } catch (err: unknown) {
        results.push({
          leadId,
          success: false,
          error: err instanceof Error ? err.message : 'Failed to delete lead',
        });
      }
    }
    return { results };
  }
}

export const leadsService = new LeadsService();
