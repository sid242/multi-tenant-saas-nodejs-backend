import { Router } from 'express';

import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import * as controller from './analytics.controller';
import * as dto from './analytics.dto';
import { requireReportCreate, requireReportExport, requireReportRead } from './reports.policy';

// Router mounted at /api/v1/tenants/:tenantId
export const tenantAnalyticsRouter = Router({ mergeParams: true });

tenantAnalyticsRouter.use(requireAuth, requireTenant);

// 1. Dashboard Overview
tenantAnalyticsRouter.get(
  '/analytics/overview',
  requirePermission('analytics:read'),
  requireResourcePolicy({
    resource: 'analytics',
    action: 'read',
    getTargetResource: async (req) => ({ tenantId: req.tenant!.id }),
  }),
  validate({ query: dto.analyticsOverviewQueryDto }),
  controller.getAnalyticsOverview,
);

tenantAnalyticsRouter.get(
  '/analytics/timeseries',
  requirePermission('analytics:read'),
  requireResourcePolicy({
    resource: 'analytics',
    action: 'read',
    getTargetResource: async (req) => ({ tenantId: req.tenant!.id }),
  }),
  validate({ query: dto.analyticsOverviewQueryDto }),
  controller.getAnalyticsTimeSeries,
);

// 2. Usage Metering
tenantAnalyticsRouter.post(
  '/usage',
  requirePermission('usage:create'),
  validate({ body: dto.recordUsageEventDto }),
  requireResourcePolicy({
    resource: 'usage',
    action: 'create',
    getTargetResource: async (req) => ({
      ...dto.recordUsageEventDto.parse(req.body),
      tenantId: req.tenant!.id,
    }),
  }),
  controller.recordUsageEvent,
);

tenantAnalyticsRouter.get(
  '/usage',
  requirePermission('usage:read'),
  requireResourcePolicy({ resource: 'usage', action: 'read' }),
  validate({ query: dto.listUsageQueryDto }),
  controller.getUsageRollup,
);

// 3. Activity Feed
tenantAnalyticsRouter.get(
  '/activity',
  requirePermission('activity:read'),
  requireResourcePolicy({ resource: 'activity', action: 'read' }),
  validate({ query: dto.listActivityQueryDto }),
  controller.getActivityFeed,
);

// 4. Reports & Exports
tenantAnalyticsRouter.post(
  '/reports/definitions',
  requirePermission('reports:create'),
  validate({ body: dto.createReportDefinitionDto }),
  requireReportCreate,
  controller.createReportDefinition,
);

tenantAnalyticsRouter.get(
  '/reports/definitions',
  requirePermission('reports:read'),
  requireReportRead,
  controller.listReportDefinitions,
);

tenantAnalyticsRouter.post(
  '/reports/definitions/:id/run',
  requirePermission('reports:run'),
  validate({ params: dto.reportIdParamDto }),
  requireReportExport,
  controller.triggerReportRun,
);

tenantAnalyticsRouter.get(
  '/reports/runs',
  requirePermission('reports:read'),
  requireReportRead,
  controller.listReportRuns,
);

// Platform Metrics Router mounted at /api/v1/platform/metrics
export const platformMetricsRouter = Router();

platformMetricsRouter.use(requirePlatformAuth);

platformMetricsRouter.get(
  '/overview',
  requirePlatformPermission(PLATFORM_PERMISSIONS.METRICS_READ),
  controller.getPlatformMetricsOverview,
);
