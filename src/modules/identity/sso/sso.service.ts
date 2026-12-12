import { createHash, randomBytes } from 'node:crypto';
import { SAML } from '@node-saml/node-saml';
import * as jose from 'jose';
import { z } from 'zod';

import { env } from '@/config/env';
import { logger } from '@/config/logger';
import type { TenantSsoConfig } from '@/db/schema';
import { decrypt, encrypt } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';
import { canonicalTenantRoleKey } from '@/modules/access/rbac/role-keys';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import * as billingService from '@/modules/billing/billing.service';
import * as authService from '@/modules/identity/auth/auth.service';
import { buildPlatformUrl, buildTenantUrl } from '@/modules/tenants/tenant-url.service';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';

import { assertVerifiedSsoDomain } from './sso-domains.service';
import { resolveSsoIdentity } from './sso-identities.repository';
import {
  CreateScimTokenDto,
  RotateScimTokenDto,
  TestSsoConnectionDto,
  UpdateTenantSsoConfigDto,
} from './sso.dto';
import { ssoRepo } from './sso.repository';
import {
  assertSafeUrl,
  extractOidcIdentity,
  oidcDiscoveryUrl,
  oidcIssuer,
  parseOidcDiscovery,
  safeFetch,
  validateReturnTo,
} from './sso.security';
import {
  consumeSsoState,
  createSsoState,
  recordSamlAssertion,
  type SsoStatePayload,
} from './sso.state';

const tokenSchema = z.object({ id_token: z.string().min(1) });
const jwksResolvers = new Map<string, ReturnType<typeof jose.createRemoteJWKSet>>();

async function readDiscovery(response: Response, configuredIssuer: string) {
  const discovery = parseOidcDiscovery(await response.json(), configuredIssuer);
  for (const url of [
    discovery.authorization_endpoint,
    discovery.token_endpoint,
    discovery.jwks_uri,
  ])
    await assertSafeUrl(url, { allowHttpInDev: true });
  return discovery;
}
function getJwksResolver(url: string) {
  const existing = jwksResolvers.get(url);
  if (existing) return existing;
  const resolver = jose.createRemoteJWKSet(new URL(url), {
    [jose.customFetch]: (input, init) => safeFetch(input, init, { allowHttpInDev: true }),
    cacheMaxAge: 600_000,
  });
  if (jwksResolvers.size >= 64) jwksResolvers.delete(jwksResolvers.keys().next().value ?? '');
  jwksResolvers.set(url, resolver);
  return resolver;
}

/**
 * Retrieves sp entity id.
 */
export function getSpEntityId(tenantId: string): string {
  const base = env.SSO_SP_ENTITY_ID_BASE || `${env.APP_PROTOCOL}://${env.PLATFORM_HOST}`;
  return `${base.replace(/\/$/, '')}/sso/sp/${tenantId}`;
}

/**
 * Retrieves acs url.
 */
export function getAcsUrl(tenantId: string, host?: string): string {
  const protocol = host?.includes('localhost') ? 'http' : env.APP_PROTOCOL;
  const targetHost = env.SSO_CALLBACK_HOST || host || env.PLATFORM_HOST;
  return `${protocol}://${targetHost}/api/v1/auth/sso/acs/${tenantId}`;
}

/**
 * Retrieves oidc callback url.
 */
export function getOidcCallbackUrl(tenantId: string, host?: string): string {
  const protocol = host?.includes('localhost') ? 'http' : env.APP_PROTOCOL;
  const targetHost = env.SSO_CALLBACK_HOST || host || env.PLATFORM_HOST;
  return `${protocol}://${targetHost}/api/v1/auth/sso/callback/oidc/${tenantId}`;
}

/** Login page URL the browser is sent to when the identity provider refuses a sign-in. */
function ssoFailureLoginUrl(state: SsoStatePayload): string {
  const host = state.targetHost ?? env.PLATFORM_HOST;
  const protocol = host.includes('localhost') ? 'http' : env.APP_PROTOCOL;
  return `${protocol}://${host}/login?error=sso_failed`;
}

/** True when the member holds the workspace OWNER role. */
async function memberIsOwner(memberId: string): Promise<boolean> {
  const roles = await rbacRepo.getMemberRoles(memberId);
  return roles.some((role) => canonicalTenantRoleKey(role) === 'OWNER');
}

/**
 * Enterprise SSO service orchestrating SAML 2.0 and OIDC authentication, JIT provisioning, and config management.
 */
export class SsoService {
  /**
   * Retrieves tenant sso config.
   */
  async getTenantSsoConfig(tenantId: string, actorUserId?: string) {
    const config = await ssoRepo.findConfigByTenantId(tenantId);
    const actorMember = actorUserId
      ? await tenantsRepo.findTenantMember(tenantId, actorUserId)
      : null;
    const breakGlassEnabled = actorMember?.ssoBypass === true;
    const spEntityId = getSpEntityId(tenantId);
    const acsUrl = getAcsUrl(tenantId);
    const oidcCallbackUrl = getOidcCallbackUrl(tenantId);
    const metadataUrl = `${env.APP_PROTOCOL}://${env.PLATFORM_HOST}/api/v1/auth/sso/metadata/${tenantId}`;

    if (!config) {
      return {
        tenantId,
        providerType: 'SAML' as const,
        status: 'DISABLED' as const,
        idpEntityId: null,
        idpSsoUrl: null,
        idpCertificate: null,
        oidcClientId: null,
        oidcClientSecret: null,
        oidcDiscoveryUrl: null,
        enforceSso: false,
        allowedDomains: [],
        defaultRoleId: null,
        jitProvisioning: true,
        breakGlassEnabled,
        spEntityId,
        acsUrl,
        oidcCallbackUrl,
        metadataUrl,
      };
    }

    return {
      ...config,
      oidcClientSecret: config.oidcClientSecret ? '••••••••' : null,
      breakGlassEnabled,
      spEntityId,
      acsUrl,
      oidcCallbackUrl,
      metadataUrl,
    };
  }

  /**
   * Updates tenant sso config.
   */
  async updateTenantSsoConfig(tenantId: string, input: UpdateTenantSsoConfigDto, actorId?: string) {
    // Assert entitlement for SSO
    await billingService.assertQuota(tenantId, 'sso.saml');

    // Validation when activating
    if (input.status === 'ACTIVE') {
      if (input.providerType === 'SAML') {
        if (!input.idpEntityId || !input.idpSsoUrl) {
          throw AppError.badRequest('IdP Entity ID and SSO URL are required to activate SAML SSO');
        }
        if (!input.idpCertificate) {
          throw AppError.badRequest('IdP X.509 Certificate is required to activate SAML SSO');
        }
      } else if (input.providerType === 'OIDC') {
        if (!input.oidcDiscoveryUrl || !input.oidcClientId) {
          throw AppError.badRequest(
            'OIDC Discovery URL and Client ID are required to activate OIDC',
          );
        }
      }

      if ((input?.allowedDomains?.length ?? 0) === 0) {
        throw AppError.badRequest('At least one claimed email domain is required to activate SSO');
      }
    }

    for (const domain of input.allowedDomains) {
      if (input.status === 'ACTIVE') await assertVerifiedSsoDomain(tenantId, domain);
    }

    // Validate default role assignment to prevent privilege escalation
    if (input.defaultRoleId) {
      const targetRole = await rbacRepo.findRoleById(input.defaultRoleId);
      if (!targetRole) {
        throw AppError.badRequest('Configured default role does not exist');
      }
      if (targetRole.tenantId && targetRole.tenantId !== tenantId)
        throw AppError.badRequest('Default role must belong to this workspace');
      const roleName = canonicalTenantRoleKey(targetRole);
      const permissions = await rbacRepo.getRolePermissionKeys(targetRole.id);
      const hasAdminRights =
        roleName === 'OWNER' ||
        roleName === 'ADMIN' ||
        permissions.includes('*') ||
        permissions.includes('roles:manage') ||
        permissions.includes('members:manage') ||
        permissions.includes('tenants:delete') ||
        permissions.some((permission) =>
          /^(roles|members):(create|update|delete|assign|manage)$/.test(permission),
        );

      if (hasAdminRights) {
        throw AppError.badRequest(
          'Default SSO/SCIM role cannot be OWNER, ADMIN, or possess administrative permissions',
        );
      }
    }

    // Encrypt client secret if provided and not the masked placeholder
    let encryptedSecret: string | undefined;
    if (input.oidcClientSecret && input.oidcClientSecret !== '••••••••') {
      encryptedSecret = encrypt(input.oidcClientSecret);
    }

    const previousConfig = await ssoRepo.findConfigByTenantId(tenantId);
    const turningOnEnforcement =
      input.enforceSso &&
      input.status === 'ACTIVE' &&
      !(previousConfig?.status === 'ACTIVE' && previousConfig.enforceSso);
    if (turningOnEnforcement) await this.assertCanEnforce(tenantId, actorId);

    const updated = await ssoRepo.upsertConfig(tenantId, {
      providerType: input.providerType,
      status: input.status,
      idpEntityId: input.idpEntityId ?? null,
      idpSsoUrl: input.idpSsoUrl ?? null,
      idpCertificate: input.idpCertificate ?? null,
      oidcClientId: input.oidcClientId ?? null,
      oidcClientSecret: encryptedSecret,
      oidcDiscoveryUrl: input.oidcDiscoveryUrl ?? null,
      enforceSso: input.enforceSso,
      allowedDomains: input.allowedDomains,
      defaultRoleId: input.defaultRoleId ?? null,
      jitProvisioning: input.jitProvisioning,
      trustUnverifiedEmail:
        input.trustUnverifiedEmail ?? previousConfig?.trustUnverifiedEmail ?? false,
      lastConnectionTestAt: null,
      lastConnectionTestSucceeded: null,
    });

    await logSecurityEvent({
      tenantId,
      userId: actorId,
      action: 'SSO_CONFIG_UPDATED',
      metadata: {
        trustUnverifiedEmail: updated.trustUnverifiedEmail,
        providerType: updated.providerType,
        status: updated.status,
      },
    });
    return {
      ...updated,
      oidcClientSecret: updated.oidcClientSecret ? '••••••••' : null,
      spEntityId: getSpEntityId(tenantId),
      acsUrl: getAcsUrl(tenantId),
      oidcCallbackUrl: getOidcCallbackUrl(tenantId),
    };
  }

  /**
   * Enforcement blocks password login, so it needs a proven way in and a way back:
   * the acting admin has signed in through the provider, and an owner has break-glass access.
   */
  private async assertCanEnforce(tenantId: string, actorId?: string): Promise<void> {
    if (!actorId || !(await ssoRepo.hasSsoIdentity(tenantId, actorId))) {
      throw new AppError(
        400,
        'Sign in once through your identity provider (for example in a private window) before enforcing SSO.',
        'SSO_ENFORCEMENT_PRECONDITION',
        { requires: 'successful_sso_login' },
      );
    }

    const members = await ssoRepo.findBreakGlassMembers(tenantId);
    for (const member of members) {
      if (await memberIsOwner(member.id)) return;
    }
    throw new AppError(
      400,
      'Enable owner break-glass access before enforcing SSO, so an owner can still sign in with a password if the identity provider fails.',
      'SSO_ENFORCEMENT_PRECONDITION',
      { requires: 'break_glass_owner' },
    );
  }

  /**
   * Lets a workspace owner turn password break-glass access on or off for themselves.
   */
  async setOwnerBreakGlass(tenantId: string, userId: string, enabled: boolean) {
    const member = await tenantsRepo.findTenantMember(tenantId, userId);
    if (!member || member.status !== 'ACTIVE' || member.deletedAt) {
      throw AppError.forbidden('You are not an active member of this workspace');
    }
    if (!(await memberIsOwner(member.id))) {
      throw AppError.forbidden('Only a workspace owner can use break-glass access');
    }

    await ssoRepo.setMemberSsoBypass(tenantId, member.id, enabled);
    await logSecurityEvent({
      tenantId,
      userId,
      action: 'SSO_BREAK_GLASS_UPDATED',
      entityType: 'User',
      entityId: userId,
      metadata: { enabled },
    });
    return { enabled };
  }

  /**
   * Handles test sso connection.
   */
  async testSsoConnection(input: TestSsoConnectionDto, tenantId?: string) {
    const saved = tenantId ? await ssoRepo.findConfigByTenantId(tenantId) : null;
    const matchesSaved =
      saved?.providerType === input.providerType &&
      (input.providerType === 'SAML'
        ? saved.idpSsoUrl === (input.idpSsoUrl ?? null) &&
          saved.idpEntityId === (input.idpEntityId ?? null) &&
          (saved.idpCertificate ?? '').trim() === (input.idpCertificate ?? '').trim()
        : saved.oidcDiscoveryUrl === (input.oidcDiscoveryUrl ?? null));
    let passed = false;
    try {
      const result = await this.validateSsoConnection(input);
      passed = result.success;
      return result;
    } finally {
      if (tenantId && saved && matchesSaved) {
        await ssoRepo.recordConnectionTest(tenantId, saved.updatedAt, passed);
      }
    }
  }

  private async validateSsoConnection(input: TestSsoConnectionDto) {
    if (input.providerType === 'SAML') {
      if (!input.idpSsoUrl) {
        throw AppError.badRequest('IdP SSO URL is required for testing SAML connection');
      }

      // SSRF check on SSO URL
      await assertSafeUrl(input.idpSsoUrl, { allowHttpInDev: true });

      if (input.idpCertificate) {
        const cert = input.idpCertificate.trim();
        const hasHeader = cert.includes('BEGIN CERTIFICATE');
        const hasFooter = cert.includes('END CERTIFICATE');
        if (!hasHeader || !hasFooter) {
          throw AppError.badRequest(
            'Invalid X.509 certificate: missing BEGIN/END CERTIFICATE header/footer',
          );
        }
      }

      return {
        success: true,
        message:
          'SAML URL and certificate format checks passed. Verify sign-in with your identity provider before enforcement.',
        details: {
          ssoUrl: input.idpSsoUrl,
          hasCert: Boolean(input.idpCertificate),
        },
      };
    }

    // OIDC Test
    if (!input.oidcDiscoveryUrl) {
      throw AppError.badRequest('OIDC Discovery URL is required for testing OIDC connection');
    }

    // Fetch and validate openid-configuration with SSRF protection
    const wellKnownUrl = oidcDiscoveryUrl(input.oidcDiscoveryUrl);
    try {
      const res = await safeFetch(
        wellKnownUrl,
        { headers: { Accept: 'application/json' } },
        { allowHttpInDev: true },
      );
      if (!res.ok) {
        throw AppError.badRequest(`OIDC discovery endpoint returned HTTP ${res.status}`);
      }
      const data = await readDiscovery(
        res,
        input.idpEntityId ?? oidcIssuer(input.oidcDiscoveryUrl),
      );
      if (!data.authorization_endpoint || !data.token_endpoint || !data.jwks_uri) {
        throw AppError.badRequest('OIDC discovery response is missing required OAuth endpoints');
      }

      return {
        success: true,
        message: 'OIDC Discovery document successfully resolved and validated',
        details: {
          issuer: data.issuer,
          authorizationEndpoint: data.authorization_endpoint,
          tokenEndpoint: data.token_endpoint,
          jwksUri: data.jwks_uri,
        },
      };
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const errMsg = err instanceof Error ? err.message : 'Network error';
      throw AppError.badRequest(`Failed to reach OIDC discovery endpoint: ${errMsg}`);
    }
  }

  /**
   * Retrieves sp metadata.
   */
  async getSpMetadata(tenantId: string, host?: string): Promise<string> {
    const spEntityId = getSpEntityId(tenantId);
    const acsUrl = getAcsUrl(tenantId, host);

    const saml = new SAML({
      callbackUrl: acsUrl,
      issuer: spEntityId,
      entryPoint: 'https://placeholder.invalid',
      idpCert: 'dummy',
    });

    return saml.generateServiceProviderMetadata(null, null);
  }

  /**
   * Creates scim token.
   */
  async createScimToken(tenantId: string, userId: string, input: CreateScimTokenDto) {
    await billingService.assertQuota(tenantId, 'sso.scim');

    const rawSecret = randomBytes(24).toString('base64url');
    const rawToken = `scim_${rawSecret}`;
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const tokenPrefix = `${rawToken.slice(0, 10)}...`;

    const days = input.expiresInDays ?? 365;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    const record = await ssoRepo.createScimToken({
      tenantId,
      name: input.name,
      tokenHash,
      tokenPrefix,
      allowedIps: input.allowedIps ?? [],
      status: 'ACTIVE',
      expiresAt,
      createdByUserId: userId,
    });

    return {
      rawToken,
      token: {
        id: record.id,
        name: record.name,
        tokenPrefix: record.tokenPrefix,
        allowedIps: record.allowedIps,
        status: record.status,
        expiresAt: record.expiresAt,
        lastUsedAt: record.lastUsedAt,
        lastUsedIp: record.lastUsedIp,
        createdAt: record.createdAt,
      },
    };
  }

  /**
   * Lists scim tokens.
   */
  async listScimTokens(tenantId: string) {
    const tokens = await ssoRepo.listScimTokens(tenantId);
    return tokens.map((t) => ({
      id: t.id,
      name: t.name,
      tokenPrefix: t.tokenPrefix,
      allowedIps: t.allowedIps,
      status: t.status,
      lastUsedAt: t.lastUsedAt,
      lastUsedIp: t.lastUsedIp,
      expiresAt: t.expiresAt,
      createdAt: t.createdAt,
    }));
  }

  /**
   * Rotates scim token.
   */
  async rotateScimToken(tenantId: string, tokenId: string, input: RotateScimTokenDto) {
    await billingService.assertQuota(tenantId, 'sso.scim');

    const existing = await ssoRepo.findScimTokenById(tenantId, tokenId);
    if (!existing) {
      throw AppError.notFound('SCIM token not found');
    }

    const rawSecret = randomBytes(24).toString('base64url');
    const rawToken = `scim_${rawSecret}`;
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const tokenPrefix = `${rawToken.slice(0, 10)}...`;

    const days = input.expiresInDays ?? 365;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    const rotated = await ssoRepo.rotateScimToken(
      tenantId,
      tokenId,
      tokenHash,
      tokenPrefix,
      expiresAt,
    );

    if (!rotated) {
      throw AppError.notFound('Failed to rotate SCIM token');
    }

    return {
      rawToken,
      token: {
        id: rotated.id,
        name: rotated.name,
        tokenPrefix: rotated.tokenPrefix,
        allowedIps: rotated.allowedIps,
        status: rotated.status,
        expiresAt: rotated.expiresAt,
        lastUsedAt: rotated.lastUsedAt,
        lastUsedIp: rotated.lastUsedIp,
        updatedAt: rotated.updatedAt,
      },
    };
  }

  /**
   * Revokes scim token.
   */
  async revokeScimToken(tenantId: string, tokenId: string) {
    const revoked = await ssoRepo.revokeScimToken(tenantId, tokenId);
    if (!revoked) {
      throw AppError.notFound('SCIM token not found or already revoked');
    }
    return { success: true, message: 'SCIM token revoked successfully' };
  }

  /** Accepts the browser host only if it is this workspace's canonical host or the platform host. */
  private async resolveTargetHost(
    tenantId: string,
    candidate: string | undefined,
    fallback: string,
  ): Promise<string> {
    const normalized = candidate?.split(',')[0]?.trim().toLowerCase();
    if (!normalized) return fallback;
    const allowed = [
      new URL(await buildTenantUrl(tenantId, '')).host,
      new URL(buildPlatformUrl('/')).host,
    ].map((host) => host.toLowerCase());
    return allowed.includes(normalized) ? normalized : fallback;
  }

  /**
   * Handles lookup sso.
   */
  async lookupSso(email: string) {
    const domain = email?.split('@')?.[1]?.trim()?.toLowerCase();
    if (!domain) {
      return { ssoAvailable: false };
    }

    const config = await ssoRepo.findActiveConfigByDomain(domain);
    if (!config) {
      return { ssoAvailable: false };
    }

    const tenant = await tenantsRepo.findTenantById(config.tenantId);
    if (!tenant || tenant.status !== 'ACTIVE') {
      return { ssoAvailable: false };
    }

    // Never leak tenant IDs or workspace details in public unauthenticated lookup
    return {
      ssoAvailable: true,
      redirectUrl: `/api/v1/auth/sso/initiate?email=${encodeURIComponent(email)}`,
    };
  }

  /**
   * Handles initiate sso.
   */
  async initiateSso(
    params: {
      email?: string;
      tenantId?: string;
      tenantSlug?: string;
      returnTo?: string;
    },
    reqHost?: string,
    clientHost?: string,
  ) {
    let tenantId = params.tenantId;

    if (!tenantId && params.tenantSlug) {
      const tenant = await tenantsRepo.findTenantBySlug(params.tenantSlug);
      tenantId = tenant?.id;
    }

    if (!tenantId && params.email) {
      const domain = params.email.split('@')[1]?.trim()?.toLowerCase();
      if (domain) {
        const activeCfg = await ssoRepo.findActiveConfigByDomain(domain);
        if (activeCfg?.tenantId) {
          tenantId = activeCfg.tenantId;
        }
      }
    }

    if (!tenantId) {
      throw AppError.badRequest('Unable to resolve workspace for SSO initiation');
    }

    const config = await ssoRepo.findConfigByTenantId(tenantId);
    if (!config || config.status !== 'ACTIVE') {
      throw AppError.badRequest('SSO is not actively configured for this workspace');
    }

    // `host` serves the identity provider's callbacks (the API); `targetHost` receives the session (the app).
    const host = env.SSO_CALLBACK_HOST || reqHost || env.PLATFORM_HOST;
    const targetHost = await this.resolveTargetHost(tenantId, clientHost, host);
    const validatedReturnTo = validateReturnTo(params.returnTo);
    const nonce = randomBytes(16).toString('hex');

    if (config.providerType === 'SAML') {
      if (!config.idpSsoUrl || !config.idpCertificate) {
        throw AppError.badRequest('Incomplete SAML configuration in workspace');
      }

      const spEntityId = getSpEntityId(tenantId);
      const acsUrl = getAcsUrl(tenantId, host);

      const saml = new SAML({
        callbackUrl: acsUrl,
        issuer: spEntityId,
        entryPoint: config.idpSsoUrl,
        idpCert: config.idpCertificate,
        audience: spEntityId,
        idpIssuer: config.idpEntityId ?? undefined,
        wantAssertionsSigned: true,
        acceptedClockSkewMs: 120000,
      });

      // Generate server-side state token
      const stateId = await createSsoState({
        tenantId,
        nonce,
        returnTo: validatedReturnTo,
        host,
        targetHost,
        providerType: 'SAML',
      });

      const redirectUrl = await saml.getAuthorizeUrlAsync(stateId, {});

      return {
        redirectUrl,
        providerType: 'SAML' as const,
      };
    }

    // OIDC Flow with PKCE
    if (!config.oidcDiscoveryUrl || !config.oidcClientId) {
      throw AppError.badRequest('Incomplete OIDC configuration in workspace');
    }

    // Discover OIDC endpoints
    const wellKnownUrl = oidcDiscoveryUrl(config.oidcDiscoveryUrl);
    const discoveryRes = await safeFetch(
      wellKnownUrl,
      { headers: { Accept: 'application/json' } },
      { allowHttpInDev: true },
    );
    if (!discoveryRes.ok) {
      throw AppError.internal('Failed to discover OIDC provider configuration');
    }
    const discovery = await readDiscovery(
      discoveryRes,
      config.idpEntityId ?? oidcIssuer(config.oidcDiscoveryUrl),
    );

    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

    const stateId = await createSsoState({
      tenantId,
      nonce,
      codeVerifier,
      returnTo: validatedReturnTo,
      host,
      targetHost,
      providerType: 'OIDC',
    });

    const oidcRedirectUrl = new URL(discovery.authorization_endpoint);
    oidcRedirectUrl.searchParams.set('client_id', config.oidcClientId);
    oidcRedirectUrl.searchParams.set('redirect_uri', getOidcCallbackUrl(tenantId, host));
    oidcRedirectUrl.searchParams.set('response_type', 'code');
    oidcRedirectUrl.searchParams.set('scope', 'openid profile email');
    oidcRedirectUrl.searchParams.set('state', stateId);
    oidcRedirectUrl.searchParams.set('nonce', nonce);
    oidcRedirectUrl.searchParams.set('code_challenge', codeChallenge);
    oidcRedirectUrl.searchParams.set('code_challenge_method', 'S256');

    return {
      redirectUrl: oidcRedirectUrl.toString(),
      providerType: 'OIDC' as const,
    };
  }

  /**
   * Handles saml acs.
   */
  async handleSamlAcs(
    input: { SAMLResponse?: string; RelayState?: string },
    pathTenantId?: string,
  ): Promise<{ redirectUrl: string; handoffUrl: string; code: string; returnTo: string }> {
    const stateId = input.RelayState;
    if (!stateId) {
      throw AppError.unauthorized('Missing SSO RelayState');
    }

    const state = await consumeSsoState(stateId);
    if (!state || state.providerType !== 'SAML') {
      throw AppError.unauthorized('Invalid, expired, or already-used SSO state context');
    }

    const tenantId = state.tenantId;
    if (pathTenantId && pathTenantId !== tenantId) {
      throw AppError.unauthorized('SSO tenant context mismatch between URL and signed state');
    }

    const config = await ssoRepo.findConfigByTenantId(tenantId);
    if (!config || config.status !== 'ACTIVE' || !config.idpCertificate) {
      throw AppError.unauthorized('SSO configuration is inactive or missing IdP certificate');
    }

    if (!input.SAMLResponse) {
      throw AppError.unauthorized('Missing SAMLResponse in ACS payload');
    }

    const spEntityId = getSpEntityId(tenantId);
    const acsUrl = getAcsUrl(tenantId, state.host);

    const saml = new SAML({
      callbackUrl: acsUrl,
      issuer: spEntityId,
      idpCert: config.idpCertificate,
      entryPoint: config.idpSsoUrl || 'https://placeholder.invalid',
      audience: spEntityId,
      idpIssuer: config.idpEntityId ?? undefined,
      wantAssertionsSigned: true,
      acceptedClockSkewMs: 120000,
    });

    type SamlProfile = Awaited<ReturnType<SAML['validatePostResponseAsync']>>['profile'];
    let profile: SamlProfile;
    try {
      const result = await saml.validatePostResponseAsync({ SAMLResponse: input.SAMLResponse });
      profile = result.profile;
    } catch (err: unknown) {
      logger.warn({ err, tenantId }, 'SAML signature or assertion validation failed');
      await logSecurityEvent({
        tenantId,
        action: 'SSO_LOGIN_FAILED',
        result: 'FAILURE',
        reason: 'SAML signature or assertion invalid',
      });
      throw AppError.unauthorized('SAML assertion invalid or signature verification failed');
    }

    if (!profile) {
      throw AppError.unauthorized('No profile returned from SAML assertion');
    }

    const assertionRecord = profile as unknown as Record<string, unknown>;
    const assertionId =
      (typeof profile.getAssertion === 'function'
        ? (profile.getAssertion() as { $?: { ID?: string } } | undefined)?.$?.ID
        : undefined) ||
      (typeof assertionRecord.sessionIndex === 'string'
        ? assertionRecord.sessionIndex
        : undefined) ||
      createHash('sha256').update(input.SAMLResponse).digest('hex');
    await recordSamlAssertion(assertionId);

    // InResponseTo check if requestId was tracked
    const inResponseTo =
      typeof assertionRecord.inResponseTo === 'string' ? assertionRecord.inResponseTo : undefined;
    if (state.requestId && inResponseTo && inResponseTo !== state.requestId) {
      throw AppError.unauthorized('SAML InResponseTo does not match initial request');
    }

    // Extract email attribute from verified assertion
    const rawEmail =
      profile.email ||
      assertionRecord.mail ||
      assertionRecord['urn:oid:0.9.2342.19200300.100.1.1'] ||
      profile.nameID;
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : undefined;

    if (!email || !email.includes('@')) {
      throw AppError.unauthorized('Verified SAML assertion is missing a valid email address');
    }

    const name =
      (typeof assertionRecord.displayName === 'string' ? assertionRecord.displayName : undefined) ||
      (typeof assertionRecord.cn === 'string' ? assertionRecord.cn : undefined) ||
      (typeof assertionRecord.name === 'string' ? assertionRecord.name : undefined) ||
      `${typeof assertionRecord.firstName === 'string' ? assertionRecord.firstName : ''} ${typeof assertionRecord.lastName === 'string' ? assertionRecord.lastName : ''}`.trim() ||
      email.split('@')[0] ||
      email;

    return this.completeSsoLoginAndHandoff({
      tenantId,
      email,
      name,
      config,
      state,
      authMethod: 'SAML',
      issuer: config.idpEntityId ?? '',
      subject: typeof profile.nameID === 'string' ? profile.nameID : '',
    });
  }

  /**
   * Handles oidc callback.
   */
  async handleOidcCallback(
    query: { code?: string; state?: string; error?: string; error_description?: string },
    pathTenantId?: string,
  ): Promise<{ redirectUrl: string; handoffUrl: string; code: string; returnTo: string }> {
    const stateId = query.state;
    if (!stateId) {
      throw AppError.unauthorized('Missing OIDC state parameter');
    }

    // Consume the state first so an error callback cannot be replayed either.
    const state = await consumeSsoState(stateId);
    if (!state || state.providerType !== 'OIDC') {
      throw AppError.unauthorized('Invalid, expired, or already-used OIDC state context');
    }

    if (query.error) {
      logger.warn(
        { tenantId: state.tenantId, error: query.error },
        'OIDC provider returned an error instead of a code',
      );
      await logSecurityEvent({
        tenantId: state.tenantId,
        action: 'SSO_LOGIN_FAILED',
        result: 'FAILURE',
        reason: `OIDC provider error: ${query.error}`,
      });
      throw new AppError(401, 'OIDC authentication was not completed', 'SSO_PROVIDER_ERROR', {
        loginUrl: ssoFailureLoginUrl(state),
      });
    }

    const tenantId = state.tenantId;
    if (pathTenantId && pathTenantId !== tenantId) {
      throw AppError.unauthorized('SSO tenant context mismatch between URL and signed state');
    }

    const config = await ssoRepo.findConfigByTenantId(tenantId);
    if (!config || config.status !== 'ACTIVE' || !config.oidcDiscoveryUrl || !config.oidcClientId) {
      throw AppError.unauthorized('OIDC configuration is inactive or incomplete');
    }

    if (!query.code) {
      throw AppError.unauthorized('Missing authorization code in OIDC callback');
    }

    // Discover endpoints
    const wellKnownUrl = oidcDiscoveryUrl(config.oidcDiscoveryUrl);
    const discoveryRes = await safeFetch(
      wellKnownUrl,
      { headers: { Accept: 'application/json' } },
      { allowHttpInDev: true },
    );
    if (!discoveryRes.ok) {
      throw AppError.internal('Failed to retrieve OIDC discovery document');
    }
    const discovery = await readDiscovery(
      discoveryRes,
      config.idpEntityId ?? oidcIssuer(config.oidcDiscoveryUrl),
    );

    // Decrypt client secret if stored
    let clientSecret = config.oidcClientSecret;
    if (clientSecret) {
      try {
        clientSecret = decrypt(clientSecret);
      } catch {
        throw AppError.unauthorized('OIDC client secret must be reconfigured');
      }
    }

    // Exchange authorization code for tokens
    const bodyParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code: query.code,
      redirect_uri: getOidcCallbackUrl(tenantId, state.host),
      client_id: config.oidcClientId,
      code_verifier: state.codeVerifier || '',
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    };

    if (clientSecret) {
      headers.Authorization = `Basic ${Buffer.from(`${config.oidcClientId}:${clientSecret}`).toString('base64')}`;
    }

    const tokenRes = await safeFetch(
      discovery.token_endpoint,
      {
        method: 'POST',
        headers,
        body: bodyParams.toString(),
      },
      { allowHttpInDev: true },
    );

    if (!tokenRes.ok) {
      logger.warn({ status: tokenRes.status, tenantId }, 'OIDC token exchange failed');
      throw AppError.unauthorized('OIDC code exchange failed');
    }

    const tokenData = tokenSchema.parse(await tokenRes.json());
    if (!tokenData.id_token) {
      throw AppError.unauthorized('OIDC token endpoint did not return an ID token');
    }

    // Verify ID Token signature and claims via JWKS
    const JWKS = getJwksResolver(discovery.jwks_uri);
    let claims: jose.JWTPayload;
    try {
      const verified = await jose.jwtVerify(tokenData.id_token, JWKS, {
        issuer: config.idpEntityId ?? oidcIssuer(config.oidcDiscoveryUrl),
        audience: config.oidcClientId,
      });
      claims = verified.payload;
    } catch (err: unknown) {
      logger.warn({ err, tenantId }, 'OIDC ID token signature verification failed');
      await logSecurityEvent({
        tenantId,
        action: 'SSO_LOGIN_FAILED',
        result: 'FAILURE',
        reason: 'OIDC ID token verification failed',
      });
      throw AppError.unauthorized('OIDC ID token verification failed');
    }

    // Verify nonce
    if (claims.nonce !== state.nonce) {
      throw AppError.unauthorized('OIDC nonce mismatch (replay protection)');
    }

    const identity = extractOidcIdentity(claims, config.trustUnverifiedEmail === true);
    const email = identity.email;
    const name = identity.name ?? identity.preferred_username ?? email.split('@')[0] ?? 'User';

    return this.completeSsoLoginAndHandoff({
      tenantId,
      email,
      name,
      config,
      state,
      authMethod: 'OIDC',
      issuer: typeof claims.iss === 'string' ? claims.iss : '',
      subject: typeof claims.sub === 'string' ? claims.sub : '',
    });
  }

  private async completeSsoLoginAndHandoff(params: {
    tenantId: string;
    email: string;
    name: string;
    config: TenantSsoConfig;
    state: SsoStatePayload;
    issuer: string;
    subject: string;
    authMethod: 'SAML' | 'OIDC';
  }): Promise<{ redirectUrl: string; handoffUrl: string; code: string; returnTo: string }> {
    const { tenantId, email, name, config, state, authMethod, issuer, subject } = params;
    if (!issuer || !subject)
      throw AppError.unauthorized('Stable SSO issuer and subject are required');

    // Domain validation
    const emailDomain = email.split('@')?.[1]?.toLowerCase();
    if (!emailDomain || !config.allowedDomains.includes(emailDomain)) {
      await logSecurityEvent({
        tenantId,
        action: 'SSO_LOGIN_FAILED',
        result: 'FAILURE',
        reason: `Email domain '${emailDomain}' is not authorized`,
      });
      throw AppError.forbidden(
        `Email domain '${emailDomain}' is not authorized for this workspace SSO`,
      );
    }

    await assertVerifiedSsoDomain(tenantId, emailDomain);
    const user = await resolveSsoIdentity({ tenantId, issuer, subject, email, name, config });

    // Issue secure handoff session code
    // Stamp the session as SSO so workspace enforcement and auth-method policies accept it.
    const handoff = await authService.createHandoff(
      user.id,
      { tenantId, targetHost: state.targetHost ?? state.host },
      'SSO',
    );

    await logSecurityEvent({
      tenantId,
      userId: user.id,
      action: 'SSO_LOGIN_SUCCESS',
      result: 'SUCCESS',
      metadata: { authMethod, email, issuer, subject },
    });

    const returnTo = validateReturnTo(state.returnTo);
    const redirect = new URL(handoff.handoffUrl);
    redirect.searchParams.set('next', returnTo);
    const redirectUrl = redirect.toString();

    return {
      redirectUrl,
      handoffUrl: handoff.handoffUrl,
      code: handoff.code,
      returnTo,
    };
  }
}

export const ssoService = new SsoService();
