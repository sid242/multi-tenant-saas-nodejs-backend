import { and, asc, desc, eq, getTableColumns, ilike, or, sql, SQL } from 'drizzle-orm';

import { Database } from '@/config/db';
import { Lead, leads } from '@/db/schema/crm/leads';
import { tenantMembers } from '@/db/schema/tenancy/tenant-members';
import { tenantDb } from '@/db/tenancy/context';
import {
  listActiveMemberOptions,
  listDepartmentOptions,
  listShiftOptions,
  resolveDepartmentNameMap,
  resolveShiftNameMap,
} from '@/db/tenancy/org-scope';
import { escapeLike } from '@/lib/utils';
import { resourceActionFlag } from '@/modules/access/pbac/context/pbac.resource-scope';
import * as geoRepo from '@/modules/geo/geo.repository';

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

export type LeadWithValueMinor = Lead & {
  valueMinor: number;
  departmentName?: string | null;
  shiftName?: string | null;
  countryName?: string | null;
  stateName?: string | null;
  districtName?: string | null;
  localityName?: string | null;
};

async function enrichLeads<T extends Lead & { valueMinor: number }>(
  tenantId: string,
  rows: T[],
  targetDb: Database,
): Promise<Array<T & LeadWithValueMinor>> {
  if (rows.length === 0) return [];
  const [deptMap, shiftMap, geoMap] = await Promise.all([
    resolveDepartmentNameMap(
      tenantId,
      rows.map((r) => r.departmentScopeId),
      targetDb,
    ),
    resolveShiftNameMap(
      tenantId,
      rows.map((r) => r.shiftId),
      targetDb,
    ),
    geoRepo.getGeoNameMap(
      rows.flatMap((r) => [r.countryGeoId, r.stateGeoId, r.districtGeoId, r.localityGeoId]),
    ),
  ]);
  return rows.map((row) => ({
    ...row,
    departmentName: row.departmentScopeId ? (deptMap.get(row.departmentScopeId) ?? null) : null,
    shiftName: row.shiftId ? (shiftMap.get(row.shiftId) ?? null) : null,
    countryName: row.countryGeoId ? (geoMap.get(row.countryGeoId) ?? null) : null,
    stateName: row.stateGeoId ? (geoMap.get(row.stateGeoId) ?? null) : null,
    districtName: row.districtGeoId ? (geoMap.get(row.districtGeoId) ?? null) : null,
    localityName: row.localityGeoId ? (geoMap.get(row.localityGeoId) ?? null) : null,
  }));
}

function leadWhere(tenantId: string, filters: LeadFilters, scope?: SQL) {
  const filtersByColumn = {
    departmentScopeId: leads.departmentScopeId,
    shiftId: leads.shiftId,
    countryGeoId: leads.countryGeoId,
    stateGeoId: leads.stateGeoId,
    districtGeoId: leads.districtGeoId,
    localityGeoId: leads.localityGeoId,
    status: leads.status,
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
    return listActiveMemberOptions(tenantId, targetDb);
  }

  /**
   * Lists active workspace departments and shifts for lead forms and filters.
   */
  async listOrgOptions(tenantId: string, targetDb: Database = tenantDb()) {
    const [departments, shifts] = await Promise.all([
      listDepartmentOptions(tenantId, targetDb),
      listShiftOptions(tenantId, targetDb),
    ]);
    return { departments, shifts };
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

    if (!record) return null;
    const [enriched] = await enrichLeads(tenantId, [record], targetDb);
    return enriched ?? null;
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

    const enrichedItems = await enrichLeads(tenantId, items ?? [], targetDb);

    return {
      items: enrichedItems,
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
        departmentScopeId: resource.departmentScopeId,
        shiftId: resource.shiftId,
        countryGeoId: data.countryGeoId,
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

    const [enriched] = await enrichLeads(
      tenantId,
      [{ ...created, valueMinor: created.value }],
      targetDb,
    );
    return enriched!;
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
    if (data.departmentScopeId !== undefined)
      updateValues.departmentScopeId = data.departmentScopeId;
    if (data.shiftId !== undefined) updateValues.shiftId = data.shiftId;
    if (data.countryGeoId !== undefined) updateValues.countryGeoId = data.countryGeoId;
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

    if (!updated) return null;
    const [enriched] = await enrichLeads(
      tenantId,
      [{ ...updated, valueMinor: updated.value }],
      targetDb,
    );
    return enriched ?? null;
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
