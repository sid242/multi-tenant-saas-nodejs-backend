import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { getClientIp } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import { runWithPolicyEnvironment } from '@/modules/access/pbac/context/policy-environment';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import { isModuleAvailable } from '@/modules/optional-modules/availability';
import { optionalModules } from '@/modules/optional-modules/registry';

import { searchPlatform } from './platform-search.service';
import type { SearchItem, SearchQueryDto } from './search.dto';
import * as service from './search.service';

export const handleGlobalSearch = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.valid?.query ?? req.query) as SearchQueryDto;
  const permissions = req.permissions ?? [];
  const extraPages: SearchItem[] = [];
  const leadsAvailable = req.tenant
    ? await isModuleAvailable('leads', req.tenant.id).catch(() => false)
    : false;
  if (req.tenant && (!query.types || query.types.includes('pages')) && leadsAvailable) {
    const canRead =
      permissions.includes('*') ||
      (
        await pbacService
          .getPossiblePermissions(req.tenant.id, req.membership?.roleIds ?? [], 'leads')
          .catch((): string[] => [])
      ).includes('leads:read');
    if (canRead) extraPages.push(optionalModules.leads.searchPage);
  }
  const result = await service.globalSearch(
    query,
    req.tenant?.id,
    permissions,
    extraPages,
    leadsAvailable,
  );
  res.json(AppResponse.ok(result));
});

export const handlePlatformSearch = asyncHandler(async (req: Request, res: Response) => {
  if (!req.staff) throw AppError.unauthorized('Platform staff authentication required');
  const staff = req.staff;
  const { q, limit = 20 } = req.valid?.query as SearchQueryDto;
  const result = await runWithPolicyEnvironment(
    { ip: getClientIp(req), currentTime: new Date() },
    () => searchPlatform(staff, q, limit),
  );
  res.json(AppResponse.ok(result));
});
