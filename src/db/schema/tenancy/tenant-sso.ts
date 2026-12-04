import { relations } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { roles } from '../access/rbac';
import { users } from '../identity/users';
import { tenantMembers } from './tenant-members';
import { tenants } from './tenants';

export const ssoProviderTypeEnum = pgEnum('sso_provider_type', ['SAML', 'OIDC']);
export const ssoStatusEnum = pgEnum('sso_status', ['DISABLED', 'ACTIVE']);
export const scimTokenStatusEnum = pgEnum('scim_token_status', ['ACTIVE', 'REVOKED']);

/**
 * Tenant Enterprise SSO Configuration (SAML 2.0 / OIDC)
 */
// scope: tenant
export const tenantSsoConfigs = pgTable(
  'tenant_sso_configs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    providerType: ssoProviderTypeEnum('provider_type').notNull().default('SAML'),
    status: ssoStatusEnum('status').notNull().default('DISABLED'),
    idpEntityId: text('idp_entity_id'),
    idpSsoUrl: text('idp_sso_url'),
    idpCertificate: text('idp_certificate'),
    oidcClientId: text('oidc_client_id'),
    oidcClientSecret: text('oidc_client_secret'),
    oidcDiscoveryUrl: text('oidc_discovery_url'),
    enforceSso: boolean('enforce_sso').notNull().default(false),
    enforcedAt: ts('enforced_at'),
    allowedDomains: text('allowed_domains').array().notNull().default([]),
    defaultRoleId: uuid('default_role_id').references(() => roles.id, {
      onDelete: 'set null',
    }),
    jitProvisioning: boolean('jit_provisioning').notNull().default(true),
    trustUnverifiedEmail: boolean('trust_unverified_email').default(false),
    lastConnectionTestAt: ts('last_connection_test_at'),
    lastConnectionTestSucceeded: boolean('last_connection_test_succeeded'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex('tenant_sso_configs_tenant_id_unique').on(table.tenantId)],
);

/**
 * Tenant SCIM 2.0 Bearer Tokens
 */
// scope: tenant
export const tenantScimTokens = pgTable(
  'tenant_scim_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    tokenPrefix: text('token_prefix').notNull(),
    status: scimTokenStatusEnum('status').notNull().default('ACTIVE'),
    allowedIps: text('allowed_ips').array().notNull().default([]),
    lastUsedAt: ts('last_used_at'),
    lastUsedIp: text('last_used_ip'),
    expiresAt: ts('expires_at'),
    createdByMemberId: uuid('createdByMemberId'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('tenant_scim_tokens_tenant_actor_idx').on(table.tenantId, table.createdByMemberId),
    index('tenant_scim_tokens_tenant_status_idx').on(table.tenantId, table.status),
    foreignKey({
      name: 'tenant_scim_tokens_tenant_actor_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
  ],
);

export const tenantSsoRelations = relations(tenantSsoConfigs, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantSsoConfigs.tenantId],
    references: [tenants.id],
  }),
  defaultRole: one(roles, {
    fields: [tenantSsoConfigs.defaultRoleId],
    references: [roles.id],
  }),
}));

export const tenantScimTokensRelations = relations(tenantScimTokens, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantScimTokens.tenantId],
    references: [tenants.id],
  }),
  createdByUser: one(users, {
    fields: [tenantScimTokens.createdByUserId],
    references: [users.id],
  }),
}));

export type TenantSsoConfig = typeof tenantSsoConfigs.$inferSelect;
export type NewTenantSsoConfig = typeof tenantSsoConfigs.$inferInsert;
export type TenantScimToken = typeof tenantScimTokens.$inferSelect;
export type NewTenantScimToken = typeof tenantScimTokens.$inferInsert;
