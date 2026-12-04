import { eq } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

import { Database } from '@/config/db';
import { Lead, leads } from '@/db/schema/crm/leads';
import { tenantDb } from '@/db/tenancy/context';
import { validateOrgScope } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import { enforceProposedResource } from '@/modules/pbac/pbac.resource-scope';
import { pbacService } from '@/modules/pbac/pbac.service';
import { ActorContext, type CompiledScope } from '@/modules/pbac/pbac.types';

import { CreateLeadDto, ListLeadsQueryDto, UpdateLeadDto } from './leads.dto';
import { leadCreateResource, normalizeLeadResource } from './leads.policy';
import { leadsRepo, type LeadWithValueMinor } from './leads.repository';

/**
 * Business service for tenant-scoped CRM lead lifecycle operations and PBAC scope enforcement.
 */
export class LeadsService {
  /**
   * Lists leads.
   * @param tenantId - Input parameter.
   * @param filters - Input parameter.
   * @param actorContext - Input parameter.
   * @param roleIds - Input parameter.
   * @param isOwnerOrSupport - Input parameter.
   * @param isSupportSession - Input parameter.
   * @param supportSessionScope - Input parameter.
   * @param targetDb - Input parameter.
   * @param appliedScope - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param leadId - Input parameter.
   * @param targetDb - Input parameter.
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
   * @param tenantId - Input parameter.
   * @param data - Input parameter.
   * @param userId - Input parameter.
   * @param targetDb - Input parameter.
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
    await enforceProposedResource('leads', normalizeLeadResource(proposed));
    return leadsRepo.createLead(tenantId, proposed, userId, executor);
  }

  /**
   * Updates lead.
   * @param tenantId - Input parameter.
   * @param leadId - Input parameter.
   * @param data - Input parameter.
   * @param userId - Input parameter.
   * @param actorContext - Input parameter.
   * @param roleIds - Input parameter.
   * @param isOwnerOrSupport - Input parameter.
   * @param targetDb - Input parameter.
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
    const updated = await leadsRepo.updateLead(tenantId, leadId, data, userId, targetDb);
    if (!updated) {
      if (data.expectedVersion !== undefined)
        throw AppError.conflict('Lead was modified; reload before saving');
      throw AppError.notFound('Lead not found');
    }
    return updated;
  }

  /**
   * Deletes lead.
   * @param tenantId - Input parameter.
   * @param leadId - Input parameter.
   * @param targetDb - Input parameter.
   */
  async deleteLead(tenantId: string, leadId: string, targetDb?: Database): Promise<void> {
    await this.getLeadById(tenantId, leadId, targetDb);

    const deleted = await leadsRepo.deleteLead(tenantId, leadId, targetDb);
    if (!deleted) {
      throw AppError.notFound('Lead not found');
    }
  }
}

export const leadsService = new LeadsService();
