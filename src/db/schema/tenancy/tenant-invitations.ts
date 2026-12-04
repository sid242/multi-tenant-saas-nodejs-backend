import { sql } from 'drizzle-orm';
import { foreignKey, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { roles } from '../access/rbac';
import { invitationStatusEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { platformStaff } from '../platform/platform-staff';
import { tenantMembers } from './tenant-members';
import { tenants } from './tenants';

// scope: tenant
export const tenantInvitations = pgTable(
  'TenantInvitation',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    roleId: uuid('roleId')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    invitedByMemberId: uuid('invitedByMemberId'),
    invitedByUserId: uuid('invitedByUserId').references(() => users.id, {
      onDelete: 'set null',
    }),
    invitedByStaffId: uuid('invitedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    tokenHash: text('tokenHash').notNull().unique(),
    status: invitationStatusEnum('status').notNull().default('PENDING'),

    // Invitation metadata & tenant profile preset
    firstName: text('firstName'),
    lastName: text('lastName'),
    phone: text('phone'),
    memberCode: text('memberCode'),
    jobTitle: text('jobTitle'),
    department: text('department'),
    message: text('message'),

    expiresAt: ts('expiresAt').notNull(),
    acceptedAt: ts('acceptedAt'),
    acceptedByUserId: uuid('acceptedByUserId').references(() => users.id, {
      onDelete: 'set null',
    }),
    revokedAt: ts('revokedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('TenantInvitation_tenant_actor_idx').on(table.tenantId, table.invitedByMemberId),
    index('TenantInvitation_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('TenantInvitation_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'TenantInvitation_tenant_actor_fk',
      columns: [table.tenantId, table.invitedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'TenantInvitation_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'TenantInvitation_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    uniqueIndex('TenantInvitation_tenantId_email_pending_unique')
      .on(table.tenantId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'PENDING'`),
    index('TenantInvitation_tenantId_status_idx').on(table.tenantId, table.status),
    index('TenantInvitation_email_idx').on(table.email),
    index('TenantInvitation_tokenHash_idx').on(table.tokenHash),
  ],
);

export type TenantInvitation = typeof tenantInvitations.$inferSelect;
export type NewTenantInvitation = typeof tenantInvitations.$inferInsert;

export const publicTenantInvitation = {
  id: tenantInvitations.id,
  tenantId: tenantInvitations.tenantId,
  email: tenantInvitations.email,
  roleId: tenantInvitations.roleId,
  status: tenantInvitations.status,
  expiresAt: tenantInvitations.expiresAt,
  createdAt: tenantInvitations.createdAt,
};
