import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';

import {
  tenantScimTokens,
  tenantSsoConfigs,
  tenantSsoDomains,
  type NewTenantScimToken,
  type NewTenantSsoConfig,
  type TenantScimToken,
  type TenantSsoConfig,
} from '@/db/schema/index';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import {
  assertTenantScope,
  currentTenantCtx,
  platformDb,
  primaryDbHandle,
  tenantDb,
} from '@/db/tenancy/context';
import { withPlatformTransaction } from '@/db/tenancy/rls';

/**
 * Drizzle repository for tenant SAML/OIDC SSO configurations and domain verification records.
 */
export class SsoRepository {
  /**
   * Finds config by tenant id.
   * @param tenantId - Input parameter.
   */
  async findConfigByTenantId(tenantId: string): Promise<TenantSsoConfig | null> {
    assertTenantScope(tenantId);
    const [config] = await tenantDb()
      .select()
      .from(tenantSsoConfigs)
      .where(eq(tenantSsoConfigs.tenantId, tenantId))
      .limit(1);

    if (config) return config;

    // Fallback to primary registry if tenant context was not yet bound to dedicated
    const [primaryConfig] = await primaryDbHandle()
      .select()
      .from(tenantSsoConfigs)
      .where(eq(tenantSsoConfigs.tenantId, tenantId))
      .limit(1);

    return primaryConfig ?? null;
  }

  /**
   * Records connection test.
   * @param tenantId - Input parameter.
   * @param configUpdatedAt - Input parameter.
   * @param succeeded - Input parameter.
   */
  async recordConnectionTest(
    tenantId: string,
    configUpdatedAt: Date,
    succeeded: boolean,
  ): Promise<void> {
    assertTenantScope(tenantId);
    await tenantDb()
      .update(tenantSsoConfigs)
      .set({
        lastConnectionTestAt: new Date(),
        lastConnectionTestSucceeded: succeeded,
        updatedAt: sql`${tenantSsoConfigs.updatedAt}`,
      })
      .where(
        and(
          eq(tenantSsoConfigs.tenantId, tenantId),
          sql`date_trunc('milliseconds', ${tenantSsoConfigs.updatedAt}) = ${configUpdatedAt.toISOString()}::timestamptz`,
        ),
      );
  }

  /**
   * Finds active config by domain.
   * @param domain - Input parameter.
   */
  async findActiveConfigByDomain(domain: string): Promise<TenantSsoConfig | null> {
    const normalized = domain?.trim()?.toLowerCase();
    if (!normalized) return null;

    // Domain lookup occurs pre-login on primary registry
    const [config] = await primaryDbHandle()
      .select({ config: tenantSsoConfigs })
      .from(tenantSsoConfigs)
      .innerJoin(
        tenantSsoDomains,
        and(
          eq(tenantSsoDomains.tenantId, tenantSsoConfigs.tenantId),
          eq(tenantSsoDomains.domain, normalized),
          isNotNull(tenantSsoDomains.verifiedAt),
        ),
      )
      .where(
        and(
          eq(tenantSsoConfigs.status, 'ACTIVE'),
          sql`${normalized} = ANY(${tenantSsoConfigs.allowedDomains})`,
        ),
      )
      .limit(1);

    return config?.config ?? null;
  }

  /**
   * Upserts config.
   * @param tenantId - Input parameter.
   * @param data - Input parameter.
   */
  async upsertConfig(
    tenantId: string,
    data: Partial<NewTenantSsoConfig>,
  ): Promise<TenantSsoConfig> {
    assertTenantScope(tenantId);
    const targetDb = tenantDb();
    const [config] = await targetDb
      .insert(tenantSsoConfigs)
      .values({
        tenantId,
        ...data,
      })
      .onConflictDoUpdate({
        target: tenantSsoConfigs.tenantId,
        set: {
          ...data,
          updatedAt: new Date(),
        },
      })
      .returning();

    // If dedicated, also maintain primary registry record for domain lookup pre-login
    if (targetDb !== primaryDbHandle()) {
      await primaryDbHandle()
        .insert(tenantSsoConfigs)
        .values({
          tenantId,
          ...data,
        })
        .onConflictDoUpdate({
          target: tenantSsoConfigs.tenantId,
          set: {
            ...data,
            updatedAt: new Date(),
          },
        });
    }

    return config!;
  }

  /**
   * Creates scim token.
   * @param data - Input parameter.
   */
  async createScimToken(data: NewTenantScimToken): Promise<TenantScimToken> {
    assertTenantScope(data.tenantId);
    const [token] = await withPlatformTransaction(async (tx) => {
      const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdByUserId, tx);
      return tx
        .insert(tenantScimTokens)
        .values({ ...data, createdByMemberId })
        .returning();
    });
    return token!;
  }

  /**
   * Finds scim token by hash.
   * @param tokenHash - Input parameter.
   */
  async findScimTokenByHash(tokenHash: string): Promise<TenantScimToken | null> {
    return withPlatformTransaction(async () => {
      const [token] = await platformDb()
        .select()
        .from(tenantScimTokens)
        .where(eq(tenantScimTokens.tokenHash, tokenHash))
        .limit(1);

      return token ?? null;
    });
  }

  /**
   * Finds scim token by id.
   * @param tenantId - Input parameter.
   * @param id - Input parameter.
   */
  async findScimTokenById(tenantId: string, id: string): Promise<TenantScimToken | null> {
    return withPlatformTransaction(async () => {
      assertTenantScope(tenantId);
      const [token] = await platformDb()
        .select()
        .from(tenantScimTokens)
        .where(and(eq(tenantScimTokens.tenantId, tenantId), eq(tenantScimTokens.id, id)))
        .limit(1);
      return token ?? null;
    });
  }

  /**
   * Lists scim tokens.
   * @param tenantId - Input parameter.
   */
  async listScimTokens(tenantId: string): Promise<TenantScimToken[]> {
    return withPlatformTransaction(async () => {
      assertTenantScope(tenantId);
      return platformDb()
        .select()
        .from(tenantScimTokens)
        .where(eq(tenantScimTokens.tenantId, tenantId))
        .orderBy(desc(tenantScimTokens.createdAt));
    });
  }

  /**
   * Updates scim token last used.
   * @param id - Input parameter.
   * @param ip - Input parameter.
   */
  async updateScimTokenLastUsed(id: string, ip?: string): Promise<void> {
    return withPlatformTransaction(async () => {
      const payload: { lastUsedAt: Date; lastUsedIp?: string } = { lastUsedAt: new Date() };
      if (ip) {
        payload.lastUsedIp = ip;
      }
      await platformDb().update(tenantScimTokens).set(payload).where(eq(tenantScimTokens.id, id));
    });
  }

  /**
   * Rotates scim token.
   * @param tenantId - Input parameter.
   * @param id - Input parameter.
   * @param tokenHash - Input parameter.
   * @param tokenPrefix - Input parameter.
   * @param expiresAt - Input parameter.
   */
  async rotateScimToken(
    tenantId: string,
    id: string,
    tokenHash: string,
    tokenPrefix: string,
    expiresAt: Date | null,
  ): Promise<TenantScimToken | null> {
    return withPlatformTransaction(async () => {
      assertTenantScope(tenantId);
      const [rotated] = await platformDb()
        .update(tenantScimTokens)
        .set({
          tokenHash,
          tokenPrefix,
          expiresAt,
          status: 'ACTIVE',
          updatedAt: new Date(),
        })
        .where(and(eq(tenantScimTokens.tenantId, tenantId), eq(tenantScimTokens.id, id)))
        .returning();
      return rotated ?? null;
    });
  }

  /**
   * Revokes scim token.
   * @param tenantId - Input parameter.
   * @param id - Input parameter.
   */
  async revokeScimToken(tenantId: string, id: string): Promise<boolean> {
    return withPlatformTransaction(async () => {
      assertTenantScope(tenantId);
      const result = await platformDb()
        .update(tenantScimTokens)
        .set({ status: 'REVOKED', updatedAt: new Date() })
        .where(and(eq(tenantScimTokens.tenantId, tenantId), eq(tenantScimTokens.id, id)))
        .returning({ id: tenantScimTokens.id });

      return (result?.length ?? 0) > 0;
    });
  }
}

export const ssoRepo = new SsoRepository();
