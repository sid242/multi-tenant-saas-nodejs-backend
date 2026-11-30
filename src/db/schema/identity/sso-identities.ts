import { sql } from 'drizzle-orm';
import { index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts } from '../_columns';
import { tenants } from '../tenancy/tenants';
import { users } from './users';

// Pre-authentication ownership registry; records live only in the primary DB.
// scope: primary
export const tenantSsoDomains = pgTable(
  'TenantSsoDomain',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(),
    verificationToken: text('verificationToken').notNull(),
    verifiedAt: ts('verifiedAt'),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('TenantSsoDomain_tenantId_domain_unique').on(table.tenantId, table.domain),
    uniqueIndex('TenantSsoDomain_domain_verified_unique')
      .on(table.domain)
      .where(sql`${table.verifiedAt} IS NOT NULL`),
  ],
);

// Binds global identity to one tenant's issuer and stable subject.
// scope: primary
export const userSsoIdentities = pgTable(
  'UserSsoIdentity',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('UserSsoIdentity_tenantId_issuer_subject_unique').on(
      table.tenantId,
      table.issuer,
      table.subject,
    ),
    uniqueIndex('UserSsoIdentity_tenantId_userId_issuer_unique').on(
      table.tenantId,
      table.userId,
      table.issuer,
    ),
    index('UserSsoIdentity_userId_idx').on(table.userId),
  ],
);
