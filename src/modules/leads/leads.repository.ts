import { and, asc, desc, eq, getTableColumns, ilike, or, sql, SQL } from 'drizzle-orm';

import { Database } from '@/config/db';
import { Lead, leads } from '@/db/schema/crm/leads';
import { tenantMembers } from '@/db/schema/tenancy/tenant-members';
import { tenantDb } from '@/db/tenancy/context';
import { attachUsers } from '@/lib/attach-users';
import { escapeLike } from '@/lib/utils';
import { resourceActionFlag } from '@/modules/access/pbac/context/pbac.resource-scope';

import { CreateLeadDto, LeadFilters, ListLeadsQueryDto, UpdateLeadDto } from './leads.dto';
import { leadCreateResource } from './leads.policy';

async function leadActionColumns(tenantId: string) {
  const columns = getTableColumns(leads);
  const [canUpdate, canDelete, canReassign, canSetConfidential] = await Promise.all(
    ['update', 'delete', 'reassign', 'set_confidential'].map((action) =>
      resourceActionFlag(tenantId, 'leads', action, columns, `leads:${action}`),
    ),
  );
  return {
    canUpdate: canUpdate ?? sql<boolean>`false`,
    canDelete: canDelete ?? sql<boolean>`false`,
    canReassign: canReassign ?? sql<boolean>`false`,
    canSetConfidential: canSetConfidential ?? sql<boolean>`false`,
  };
}

async function resolveActorMemberId(
  tenantId: string,
  userId: string | undefined,
  targetDb: Database,
): Promise<string | undefined> {
  if (!userId) return undefined;
  const [member] = await targetDb
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
    .limit(1);
  return member?.id;
}

export type LeadWithValueMinor = Lead & { valueMinor: number };

function leadWhere(tenantId: string, filters: LeadFilters, scope?: SQL) {
  const filtersByColumn = {
    departmentScopeId: leads.departmentScopeId,
    shiftId: leads.shiftId,
    stateGeoId: leads.stateGeoId,
    districtGeoId: leads.districtGeoId,
    localityGeoId: leads.localityGeoId,
    status: leads.status,
    departmentId: leads.departmentId,
    regionId: leads.regionId,
    assignedMemberId: leads.assignedMemberId,
  };
  const pattern = filters.search?.trim() ? `%${escapeLike(filters.search.trim())}%` : undefined;
  return and(
    eq(leads.tenantId, tenantId),
    scope,
    ...Object.entries(filtersByColumn).map(([key, column]) => {
      const value = filters[key as keyof typeof filtersByColumn];
      return value === undefined ? undefined : eq(column, value);
    }),
    pattern
      ? or(ilike(leads.name, pattern), ilike(leads.email, pattern), ilike(leads.company, pattern))
      : undefined,
  );
}

/**
 * Tenant-scoped Drizzle repository for CRM leads and active member validation.
 */
export class LeadsRepository {
  /**
   * Lists active workspace members selectable as lead assignees.
   */
  async listAssigneeOptions(tenantId: string, targetDb: Database = tenantDb()) {
    const rows = await targetDb
      .select({
        id: tenantMembers.id,
        userId: tenantMembers.userId,
      })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.status, 'ACTIVE')));
    const enriched = await attachUsers(rows, 'userId', 'user');
    return enriched
      .map((row) => ({
        id: row.id,
        userId: row.userId,
        name: [row.user?.firstName, row.user?.lastName].filter(Boolean).join(' ') || null,
        email: row.user?.email ?? '',
      }))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
  }

  /**
   * Checks whether active member.
   */
  async isActiveMember(
    tenantId: string,
    memberId: string,
    targetDb: Database = tenantDb(),
  ): Promise<boolean> {
    const [member] = await targetDb
      .select({ id: tenantMembers.id })
      .from(tenantMembers)
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.id, memberId),
          eq(tenantMembers.status, 'ACTIVE'),
        ),
      )
      .limit(1);
    return Boolean(member);
  }

  /**
   * Finds lead by id.
   */
  async findLeadById(
    tenantId: string,
    leadId: string,
    targetDb: Database = tenantDb(),
  ): Promise<LeadWithValueMinor | null> {
    const [record] = await targetDb
      .select({
        ...getTableColumns(leads),
        valueMinor: leads.value,
        ...(await leadActionColumns(tenantId)),
      })
      .from(leads)
      .where(and(eq(leads.id, leadId), eq(leads.tenantId, tenantId)))
      .limit(1);

    return record ?? null;
  }

  /**
   * Lists leads.
   */
  async listLeads(
    tenantId: string,
    filters: ListLeadsQueryDto,
    pbacScopeClause?: SQL,
    targetDb: Database = tenantDb(),
  ): Promise<{ items: LeadWithValueMinor[]; total: number; page: number; limit: number }> {
    const whereClause = leadWhere(tenantId, filters, pbacScopeClause);
    const order = filters.sortOrder === 'asc' ? asc : desc;
    const limit = filters?.limit ?? 20;
    const page = filters?.page ?? 1;
    const offset = (page - 1) * limit;

    const [countResult] = await targetDb
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const items = await targetDb
      .select({
        ...getTableColumns(leads),
        valueMinor: leads.value,
        ...(await leadActionColumns(tenantId)),
      })
      .from(leads)
      .where(whereClause)
      .orderBy(order(leads[filters.sortBy ?? 'createdAt']), order(leads.id))
      .limit(limit)
      .offset(offset);

    return {
      items: items ?? [],
      total,
      page,
      limit,
    };
  }

  async summarizeLeads(
    tenantId: string,
    filters: LeadFilters,
    scope?: SQL,
    targetDb: Database = tenantDb(),
  ) {
    return targetDb
      .select({
        status: leads.status,
        currency: leads.currency,
        count: sql<number>`count(*)`.mapWith(Number),
        valueMinor: sql<number>`sum(${leads.value})`.mapWith(Number),
      })
      .from(leads)
      .where(leadWhere(tenantId, filters, scope))
      .groupBy(leads.status, leads.currency)
      .orderBy(asc(leads.status), asc(leads.currency));
  }

  /**
   * Creates lead.
   */
  async createLead(
    tenantId: string,
    data: CreateLeadDto,
    createdByUserId?: string,
    targetDb: Database = tenantDb(),
  ): Promise<LeadWithValueMinor> {
    const resource = await leadCreateResource(tenantId, data, createdByUserId, targetDb);
    const createdByMemberId = resource.createdByMemberId;
    const resolvedValue = data.valueMinor ?? data.value ?? 0;
    const [created] = await targetDb
      .insert(leads)
      .values({
        tenantId,
        name: data.name,
        email: data.email,
        phone: data.phone,
        company: data.company,
        status: data.status,
        value: resolvedValue,
        departmentId: data.departmentId,
        regionId: data.regionId,
        departmentScopeId: resource.departmentScopeId,
        shiftId: resource.shiftId,
        stateGeoId: data.stateGeoId,
        districtGeoId: data.districtGeoId,
        localityGeoId: data.localityGeoId,
        currency: resource.currency,
        assignedMemberId: data.assignedMemberId,
        isConfidential: data.isConfidential,
        notes: data.notes,
        createdBy: createdByUserId,
        updatedBy: createdByUserId,
        createdByMemberId,
        updatedByMemberId: createdByMemberId,
      })
      .returning();

    if (!created) {
      throw new Error('Failed to create lead');
    }

    return { ...created, valueMinor: created.value };
  }

  /**
   * Updates lead.
   */
  async updateLead(
    tenantId: string,
    leadId: string,
    data: UpdateLeadDto,
    updatedByUserId?: string,
    targetDb: Database = tenantDb(),
  ): Promise<LeadWithValueMinor | null> {
    const updatedByMemberId = await resolveActorMemberId(tenantId, updatedByUserId, targetDb);
    const updateValues: Record<string, unknown> = {
      version: sql`coalesce(${leads.version}, 1) + 1`,
      updatedBy: updatedByUserId,
      updatedByMemberId: updatedByUserId === undefined ? undefined : (updatedByMemberId ?? null),
      updatedAt: new Date(),
    };

    if (data.name !== undefined) updateValues.name = data.name;
    if (data.email !== undefined) updateValues.email = data.email;
    if (data.phone !== undefined) updateValues.phone = data.phone;
    if (data.company !== undefined) updateValues.company = data.company;
    if (data.status !== undefined) updateValues.status = data.status;
    const resolvedValue = data.valueMinor ?? data.value;
    if (resolvedValue !== undefined) updateValues.value = resolvedValue;
    if (data.departmentId !== undefined) updateValues.departmentId = data.departmentId;
    if (data.regionId !== undefined) updateValues.regionId = data.regionId;
    if (data.departmentScopeId !== undefined)
      updateValues.departmentScopeId = data.departmentScopeId;
    if (data.shiftId !== undefined) updateValues.shiftId = data.shiftId;
    if (data.stateGeoId !== undefined) updateValues.stateGeoId = data.stateGeoId;
    if (data.districtGeoId !== undefined) updateValues.districtGeoId = data.districtGeoId;
    if (data.localityGeoId !== undefined) updateValues.localityGeoId = data.localityGeoId;
    if (data.currency !== undefined) updateValues.currency = data.currency;
    if (data.assignedMemberId !== undefined) updateValues.assignedMemberId = data.assignedMemberId;
    if (data.isConfidential !== undefined) updateValues.isConfidential = data.isConfidential;
    if (data.notes !== undefined) updateValues.notes = data.notes;

    const [updated] = await targetDb
      .update(leads)
      .set(updateValues)
      .where(
        and(
          eq(leads.id, leadId),
          eq(leads.tenantId, tenantId),
          data.expectedVersion === undefined ? undefined : eq(leads.version, data.expectedVersion),
        ),
      )
      .returning();

    return updated ? { ...updated, valueMinor: updated.value } : null;
  }

  /**
   * Deletes lead.
   */
  async deleteLead(
    tenantId: string,
    leadId: string,
    targetDb: Database = tenantDb(),
  ): Promise<boolean> {
    const [deleted] = await targetDb
      .delete(leads)
      .where(and(eq(leads.id, leadId), eq(leads.tenantId, tenantId)))
      .returning();

    return !!deleted;
  }
}

export const leadsRepo = new LeadsRepository();
