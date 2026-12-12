import { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { getClientHost } from '@/lib/request-context';
import { AppResponse } from '@/lib/responses';

import * as domains from './sso-domains.service';
import { ssoDomainDto, type OidcCallbackQueryDto, type SsoInitiateQueryDto } from './sso.dto';
import { ssoService } from './sso.service';

export const getTenantSsoConfig = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const config = await ssoService.getTenantSsoConfig(tenantId, req.user?.id);
  AppResponse.ok(config, 'Tenant SSO configuration retrieved').send(res);
});

export const updateTenantSsoConfig = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const updated = await ssoService.updateTenantSsoConfig(tenantId, req.body, req.user?.id);
  AppResponse.ok(updated, 'Tenant SSO configuration updated successfully').send(res);
});

export const testSsoConnection = asyncHandler(async (req: Request, res: Response) => {
  const result = await ssoService.testSsoConnection(req.body, req.tenant?.id);
  AppResponse.ok(result, result.message).send(res);
});

export const getSpMetadata = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const xml = await ssoService.getSpMetadata(tenantId, req.headers.host);
  res.setHeader('Content-Type', 'application/xml');
  res.send(xml);
});

export const setSsoBreakGlass = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const result = await ssoService.setOwnerBreakGlass(tenantId, req.user!.id, req.body.enabled);
  AppResponse.ok(result, 'Break-glass access updated').send(res);
});

export const createScimToken = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const userId = req.user!.id;
  const result = await ssoService.createScimToken(tenantId, userId, req.body);
  AppResponse.created(result, 'SCIM token generated successfully').send(res);
});

export const listScimTokens = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const tokens = await ssoService.listScimTokens(tenantId);
  AppResponse.ok(tokens, 'SCIM tokens retrieved').send(res);
});

export const revokeScimToken = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const tokenId = req.params.tokenId as string;
  const result = await ssoService.revokeScimToken(tenantId, tokenId);
  AppResponse.ok(result, 'SCIM token revoked').send(res);
});

export const rotateScimToken = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant?.id ?? String(req.params.tenantId);
  const tokenId = req.params.tokenId as string;
  const result = await ssoService.rotateScimToken(tenantId, tokenId, req.body);
  AppResponse.ok(result, 'SCIM token rotated successfully').send(res);
});

export const lookupSso = asyncHandler(async (req: Request, res: Response) => {
  const { email } = req.body;
  const result = await ssoService.lookupSso(email);
  AppResponse.ok(result, 'SSO lookup completed').send(res);
});

export const initiateSso = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.valid?.query ?? req.query) as SsoInitiateQueryDto;
  const result = await ssoService.initiateSso(query, req.headers.host, getClientHost());
  AppResponse.ok(result, 'SSO initiated').send(res);
});

export const handleSamlAcs = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId as string | undefined;
  const result = await ssoService.handleSamlAcs(req.body, tenantId);

  // ACS standard flow: redirect browser to tenant canonical handoff URL
  // Never returns raw tokens in HTTP body
  res.redirect(302, result.redirectUrl);
});

export const handleOidcCallback = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId as string | undefined;
  const query = (req.valid?.query ?? req.query) as OidcCallbackQueryDto;
  try {
    const result = await ssoService.handleOidcCallback(query, tenantId);

    // OIDC standard flow: redirect browser to tenant canonical handoff URL
    res.redirect(302, result.redirectUrl);
  } catch (err) {
    // The identity provider refused the sign-in: send the browser back to the login page.
    const details =
      err instanceof AppError ? (err.details as { loginUrl?: string } | undefined) : undefined;
    if (err instanceof AppError && err.code === 'SSO_PROVIDER_ERROR' && details?.loginUrl) {
      res.redirect(302, details.loginUrl);
      return;
    }
    throw err;
  }
});

/**
 * Universal fallback handler for ACS / callbacks.
 * Routes SAML POST or OIDC code to appropriate handler.
 */
export const handleAcs = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId as string | undefined;

  if (req.body?.SAMLResponse) {
    const result = await ssoService.handleSamlAcs(req.body, tenantId);
    return res.redirect(302, result.redirectUrl);
  }

  if (req.query?.code || req.body?.code) {
    const code = (req.query?.code || req.body?.code) as string;
    const state = (req.query?.state || req.body?.state || req.body?.RelayState) as string;
    const result = await ssoService.handleOidcCallback({ code, state }, tenantId);
    return res.redirect(302, result.redirectUrl);
  }

  // If neither SAML nor OIDC payload was recognized, redirect to login with error
  return res.redirect(302, '/login?error=invalid_sso_response');
});

export const listSsoDomains = asyncHandler(async (req: Request, res: Response) => {
  AppResponse.ok(await domains.listSsoDomains(req.tenant!.id)).send(res);
});
export const claimSsoDomain = asyncHandler(async (req: Request, res: Response) => {
  AppResponse.created(
    await domains.claimSsoDomain(req.tenant!.id, ssoDomainDto.parse(req.body).domain, req.user!.id),
  ).send(res);
});
export const verifySsoDomain = asyncHandler(async (req: Request, res: Response) => {
  AppResponse.ok(
    await domains.verifySsoDomain(req.tenant!.id, String(req.params.domainId), req.user!.id),
  ).send(res);
});
export const removeSsoDomain = asyncHandler(async (req: Request, res: Response) => {
  AppResponse.ok(
    await domains.removeSsoDomain(req.tenant!.id, String(req.params.domainId), req.user!.id),
  ).send(res);
});
