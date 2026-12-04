import { createHash } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

import { logger } from '@/config/logger';
import { runWithTenantDb, tenantDb } from '@/db/tenancy/context';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { getClientIp, isIpAllowed } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { ssoRepo } from '@/modules/sso/sso.repository';
import { findTenantById } from '@/modules/tenants/tenants.repository';

/**
 * Express middleware requiring scim auth.
 * @param req - Input parameter.
 * @param res - Input parameter.
 * @param next - Input parameter.
 */
export async function requireScimAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  res.setHeader('Content-Type', 'application/scim+json; charset=utf-8');

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({
      schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
      status: '401',
      detail: 'Missing or malformed Authorization Bearer header',
    });
    return;
  }

  const rawToken = authHeader.slice(7).trim();
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');

  const tokenRecord = await ssoRepo.findScimTokenByHash(tokenHash);
  if (!tokenRecord || tokenRecord.status !== 'ACTIVE') {
    res.status(401).json({
      schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
      status: '401',
      detail: 'Invalid or revoked SCIM bearer token',
    });
    return;
  }

  if (tokenRecord.expiresAt && tokenRecord.expiresAt.getTime() < Date.now()) {
    res.status(401).json({
      schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
      status: '401',
      detail: 'SCIM bearer token has expired',
    });
    return;
  }

  const clientIp = getClientIp(req) ?? '';

  // IP Allow-List Enforcement
  const allowedIps = tokenRecord.allowedIps;
  if (allowedIps && allowedIps.length > 0) {
    const isAllowed = isIpAllowed(clientIp, allowedIps);
    if (!isAllowed) {
      logger.warn(
        { tokenId: tokenRecord.id, tenantId: tokenRecord.tenantId, clientIp, allowedIps },
        'SCIM request rejected: client IP not in allow-list',
      );
      res.status(403).json({
        schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
        status: '403',
        detail: `Client IP ${clientIp} is not authorized for this SCIM bearer token`,
      });
      return;
    }
  }

  // Detect IP change and audit
  if (tokenRecord.lastUsedAt && tokenRecord.lastUsedIp && tokenRecord.lastUsedIp !== clientIp) {
    logger.info(
      {
        tokenId: tokenRecord.id,
        tenantId: tokenRecord.tenantId,
        oldIp: tokenRecord.lastUsedIp,
        newIp: clientIp,
      },
      'SCIM bearer token used from new IP address',
    );
  }

  // Update last used timestamp and IP in background
  ssoRepo.updateScimTokenLastUsed(tokenRecord.id, clientIp).catch(() => {});

  // Attach tenant context strictly from verified token
  req.tenantId = tokenRecord.tenantId;

  // Resolve tenant database connection
  try {
    const tenant = await findTenantById(tokenRecord.tenantId);
    if (!tenant || tenant.deletedAt || !['ACTIVE', 'TRIALING'].includes(tenant.status)) {
      res.status(403).json({
        schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
        status: '403',
        detail: 'Workspace is unavailable',
      });
      return;
    }
    if (tenant.databaseMode === 'dedicated' && !tenant.databaseKey)
      throw AppError.serviceUnavailable('Workspace database is not configured');
    const tenantDbHandle = await getTenantDb({
      id: tenant.id,
      databaseMode: tenant.databaseMode,
      databaseKey: tenant.databaseKey ?? undefined,
      databaseSecretRef: tenant.databaseSecretRef,
      metadata:
        tenant.metadata && typeof tenant.metadata === 'object' && !Array.isArray(tenant.metadata)
          ? Object.fromEntries(Object.entries(tenant.metadata))
          : null,
    });
    req.db = tenantDbHandle;

    return runWithTenantDb(
      {
        tenantId: tokenRecord.tenantId,
        db: tenantDbHandle,
        databaseMode: tenant.databaseMode,
        enforceRls: true,
      },
      () => {
        req.db = tenantDb();
        next();
      },
    );
  } catch (err) {
    next(err);
  }
}
