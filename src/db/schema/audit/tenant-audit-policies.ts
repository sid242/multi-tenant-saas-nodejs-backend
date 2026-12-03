import { relations } from 'drizzle-orm';
import { boolean, foreignKey, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { users } from '../identity/users';
import { tenantMembers, tenants } from '../tenancy/index';

// scope: tenant
export const tenantAuditPolicies = pgTable(
  'TenantAuditPolicy',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    retentionDays: integer('retentionDays').notNull().default(90),
    exportAllowed: boolean('exportAllowed').notNull().default(true),
    complianceFramework: text('complianceFramework').notNull().default('SOC2'), // SOC2 | HIPAA | GDPR | ISO27001 | CUSTOM
    lastArchivedAt: ts('lastArchivedAt'),
    updatedBy: uuid('updatedBy').references(() => users.id, { onDelete: 'set null' }),
    updatedByMemberId: uuid('updatedByMemberId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('TenantAuditPolicy_tenantId_idx').on(table.tenantId),
    foreignKey({
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'TenantAuditPolicy_tenantId_updatedByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export const tenantAuditPoliciesRelations = relations(tenantAuditPolicies, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantAuditPolicies.tenantId],
    references: [tenants.id],
  }),
  updater: one(users, {
    fields: [tenantAuditPolicies.updatedBy],
    references: [users.id],
  }),
}));

export type TenantAuditPolicy = typeof tenantAuditPolicies.$inferSelect;
export type NewTenantAuditPolicy = typeof tenantAuditPolicies.$inferInsert;
