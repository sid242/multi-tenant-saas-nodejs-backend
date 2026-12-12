import { Router } from 'express';

import { ssoLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import { requireTenantRead, requireTenantUpdate } from '@/modules/tenants/tenants.policy';

import {
  claimSsoDomain,
  createScimToken,
  getSpMetadata,
  getTenantSsoConfig,
  handleOidcCallback,
  handleSamlAcs,
  initiateSso,
  listScimTokens,
  listSsoDomains,
  lookupSso,
  removeSsoDomain,
  revokeScimToken,
  rotateScimToken,
  setSsoBreakGlass,
  testSsoConnection,
  updateTenantSsoConfig,
  verifySsoDomain,
} from './sso.controller';
import {
  createScimTokenDto,
  oidcCallbackQueryDto,
  rotateScimTokenDto,
  samlAcsBodyDto,
  ssoBreakGlassDto,
  ssoDomainDto,
  ssoDomainParamDto,
  ssoInitiateQueryDto,
  ssoLookupDto,
  testSsoConnectionDto,
  updateTenantSsoConfigDto,
} from './sso.dto';

// Public SSO Auth Router (/api/v1/auth/sso and /sso)
export const ssoAuthRouter = Router();

// Cache-Control: no-store on all authentication and SSO paths
ssoAuthRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Throttle public lookups and initiation to prevent enumeration / DoS
ssoAuthRouter.post('/lookup', ssoLimiter, validate({ body: ssoLookupDto }), lookupSso);
ssoAuthRouter.get('/initiate', ssoLimiter, validate({ query: ssoInitiateQueryDto }), initiateSso);

// SAML ACS endpoints (both path-based tenantId and universal)
ssoAuthRouter.post('/acs/:tenantId', ssoLimiter, validate({ body: samlAcsBodyDto }), handleSamlAcs);
ssoAuthRouter.post('/acs', ssoLimiter, validate({ body: samlAcsBodyDto }), handleSamlAcs);

// OIDC Callback endpoints (both path-based tenantId and universal)
ssoAuthRouter.get(
  '/callback/oidc/:tenantId',
  ssoLimiter,
  validate({ query: oidcCallbackQueryDto }),
  handleOidcCallback,
);
ssoAuthRouter.get(
  '/callback/oidc',
  ssoLimiter,
  validate({ query: oidcCallbackQueryDto }),
  handleOidcCallback,
);

// Public SAML SP Metadata endpoint
ssoAuthRouter.get('/metadata/:tenantId', getSpMetadata);

// Tenant Workspace SSO Management Router (/api/v1/tenants/:tenantId/sso)
export const tenantSsoRouter = Router({ mergeParams: true });

tenantSsoRouter.use(requireAuth, requireTenant, requirePermission('tenants:update'));

tenantSsoRouter.get('/', requireTenantRead, getTenantSsoConfig);
tenantSsoRouter.get('/domains', ssoLimiter, requireTenantRead, listSsoDomains);
tenantSsoRouter.post(
  '/domains',
  ssoLimiter,
  requireTenantUpdate,
  validate({ body: ssoDomainDto }),
  claimSsoDomain,
);
tenantSsoRouter.post(
  '/domains/:domainId/verify',
  ssoLimiter,
  requireTenantUpdate,
  validate({ params: ssoDomainParamDto }),
  verifySsoDomain,
);
tenantSsoRouter.delete(
  '/domains/:domainId',
  ssoLimiter,
  requireTenantUpdate,
  validate({ params: ssoDomainParamDto }),
  removeSsoDomain,
);
tenantSsoRouter.put(
  '/',
  requireTenantUpdate,
  validate({ body: updateTenantSsoConfigDto }),
  updateTenantSsoConfig,
);
tenantSsoRouter.post(
  '/test',
  ssoLimiter,
  requireTenantUpdate,
  validate({ body: testSsoConnectionDto }),
  testSsoConnection,
);
tenantSsoRouter.get('/metadata', requireTenantRead, getSpMetadata);
tenantSsoRouter.put(
  '/break-glass',
  ssoLimiter,
  requireTenantUpdate,
  validate({ body: ssoBreakGlassDto }),
  setSsoBreakGlass,
);

// Tenant SCIM Management Router (/api/v1/tenants/:tenantId/scim)
export const tenantScimManagementRouter = Router({ mergeParams: true });

tenantScimManagementRouter.use(requireAuth, requireTenant, requirePermission('tenants:update'));

tenantScimManagementRouter.get('/tokens', requireTenantRead, listScimTokens);
tenantScimManagementRouter.post(
  '/tokens',
  requireTenantUpdate,
  validate({ body: createScimTokenDto }),
  createScimToken,
);
tenantScimManagementRouter.post(
  '/tokens/:tokenId/rotate',
  requireTenantUpdate,
  validate({ body: rotateScimTokenDto }),
  rotateScimToken,
);
tenantScimManagementRouter.delete('/tokens/:tokenId', requireTenantUpdate, revokeScimToken);
