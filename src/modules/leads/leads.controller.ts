import { and, eq, getTableColumns } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { Request, Response } from 'express';

import { leads } from '@/db/schema/crm/leads';
import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';
import { applyPolicyScope } from '@/modules/access/pbac/context/pbac.scope';

import {
  BulkLeadDeleteDto,
  BulkLeadStatusDto,
  CreateLeadDto,
  LeadFilters,
  LeadIdParamDto,
  ListLeadsQueryDto,
  UpdateLeadDto,
} from './leads.dto';
import { leadsRepo } from './leads.repository';
import { leadsService } from './leads.service';

export const listLeads = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const filters = (req.valid?.query ?? req.query) as ListLeadsQueryDto;
  const isOwnerOrSupport = !!req.membership?.roles?.includes('OWNER') || !!req.isSupportSession;
  const scope = isOwnerOrSupport
    ? undefined
    : await applyPolicyScope({
        req,
        resource: 'leads',
        action: 'read',
        columns: leads as unknown as Record<string, PgColumn>,
      });

  const result = await leadsService.listLeads(
    tenantId,
    filters,
    req.actorContext,
    req.membership?.roleIds,
    isOwnerOrSupport,
    !!req.isSupportSession,
    req.supportSession?.scope,
    req.db,
    scope,
  );

  res.json(
    AppResponse.ok(result.items, 'OK', {
      total: result.total,
      page: result.page,
      limit: result.limit,
    }),
  );
});

export const getLead = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const leadId =
    (req.valid?.params as Partial<LeadIdParamDto> | undefined)?.leadId ?? req.params.leadId;
  const lead = await leadsService.getLeadById(tenantId, String(leadId), req.db);

  res.json(AppResponse.ok(lead));
});

export const getLeadSummary = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const filters = req.valid?.query as LeadFilters;
  const visible = await resourcePolicyWhere(tenantId, 'leads', getTableColumns(leads));
  const nonConfidential =
    req.isSupportSession && req.supportSession?.scope !== 'FULL_ADMIN'
      ? eq(leads.isConfidential, false)
      : undefined;
  res.json(
    AppResponse.ok(
      await leadsRepo.summarizeLeads(tenantId, filters, and(visible, nonConfidential), req.db),
    ),
  );
});

export const listAssigneeOptions = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const options = await leadsRepo.listAssigneeOptions(tenantId, req.db);
  res.json(AppResponse.ok(options));
});

export const listOrgOptions = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const options = await leadsRepo.listOrgOptions(tenantId, req.db);
  res.json(AppResponse.ok(options));
});

export const createLead = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const body = (req.valid?.body ?? req.body) as CreateLeadDto;
  const created = await leadsService.createLead(tenantId, body, req.user?.id, req.db);

  res.status(201).json(AppResponse.created(created, 'Lead created successfully'));
});

export const updateLead = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const leadId = String(
    (req.valid?.params as Partial<LeadIdParamDto> | undefined)?.leadId ?? req.params.leadId,
  );
  const body = (req.valid?.body ?? req.body) as UpdateLeadDto;
  const isOwnerOrSupport = !!req.membership?.roles?.includes('OWNER') || !!req.isSupportSession;

  const updated = await leadsService.updateLead(
    tenantId,
    leadId,
    body,
    req.user?.id,
    req.actorContext,
    req.membership?.roleIds,
    isOwnerOrSupport,
    req.db,
  );

  res.json(AppResponse.ok(updated, 'Lead updated successfully'));
});

export const deleteLead = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const leadId = String(
    (req.valid?.params as Partial<LeadIdParamDto> | undefined)?.leadId ?? req.params.leadId,
  );
  await leadsService.deleteLead(tenantId, leadId, req.db);

  res.json(AppResponse.ok(null, 'Lead deleted successfully'));
});

export const bulkUpdateStatus = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const body = (req.valid?.body ?? req.body) as BulkLeadStatusDto;
  const isOwnerOrSupport = !!req.membership?.roles?.includes('OWNER') || !!req.isSupportSession;

  const result = await leadsService.bulkUpdateLeadStatus(
    tenantId,
    body,
    req.user?.id,
    req.actorContext,
    req.membership?.roleIds,
    isOwnerOrSupport,
    req.db,
  );

  res.json(AppResponse.ok(result, 'Bulk status update processed'));
});

export const bulkDelete = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const body = (req.valid?.body ?? req.body) as BulkLeadDeleteDto;
  const isOwnerOrSupport = !!req.membership?.roles?.includes('OWNER') || !!req.isSupportSession;

  const result = await leadsService.bulkDeleteLeads(
    tenantId,
    body.leadIds,
    req.actorContext,
    req.membership?.roleIds,
    isOwnerOrSupport,
    req.db,
  );

  res.json(AppResponse.ok(result, 'Bulk deletion processed'));
});
