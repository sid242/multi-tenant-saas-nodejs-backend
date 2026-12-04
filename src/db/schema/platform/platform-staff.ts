import { isNotNull } from 'drizzle-orm';
import { index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformStaffStatusEnum } from '../enums';
import { users } from '../identity/users';
import { platformRoles } from './platform-roles';

// scope: primary
export const platformStaff = pgTable(
  'PlatformStaff',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('userId').references(() => users.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    passwordHash: text('passwordHash').notNull(),
    passwordResetRequiredAt: ts('passwordResetRequiredAt'),
    displayName: text('displayName').notNull(),
    avatarUrl: text('avatarUrl'),
    employeeCode: text('employeeCode'),
    department: text('department'),
    jobTitle: text('jobTitle'),
    status: platformStaffStatusEnum('status').notNull().default('ACTIVE'),
    roleId: uuid('roleId')
      .notNull()
      .references(() => platformRoles.id, { onDelete: 'restrict' }),

    // Invitation lifecycle
    invitedAt: ts('invitedAt'),
    inviteTokenHash: text('inviteTokenHash'),
    inviteExpiresAt: ts('inviteExpiresAt'),
    invitationMessage: text('invitationMessage'),

    // Two-Factor Authentication
    twoFactorSecret: text('twoFactorSecret'), // AES-256-GCM encrypted TOTP secret
    twoFactorEnabledAt: ts('twoFactorEnabledAt'),
    twoFactorRecoveryCodes: jsonb('twoFactorRecoveryCodes').$type<string[]>(), // bcrypt-hashed recovery codes

    lastLoginAt: ts('lastLoginAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('PlatformStaff_email_idx').on(table.email),
    uniqueIndex('PlatformStaff_employeeCode_idx')
      .on(table.employeeCode)
      .where(isNotNull(table.employeeCode)),
    index('PlatformStaff_userId_idx').on(table.userId),
    index('PlatformStaff_roleId_idx').on(table.roleId),
    index('PlatformStaff_status_idx').on(table.status),
    index('PlatformStaff_department_idx').on(table.department),
    index('PlatformStaff_inviteTokenHash_idx').on(table.inviteTokenHash),
  ],
);

export type PlatformStaff = typeof platformStaff.$inferSelect;
export type NewPlatformStaff = typeof platformStaff.$inferInsert;

export const publicPlatformStaff = {
  id: platformStaff.id,
  userId: platformStaff.userId,
  email: platformStaff.email,
  displayName: platformStaff.displayName,
  avatarUrl: platformStaff.avatarUrl,
  employeeCode: platformStaff.employeeCode,
  department: platformStaff.department,
  jobTitle: platformStaff.jobTitle,
  status: platformStaff.status,
  roleId: platformStaff.roleId,
  invitedAt: platformStaff.invitedAt,
  invitationMessage: platformStaff.invitationMessage,
  twoFactorEnabledAt: platformStaff.twoFactorEnabledAt,
  lastLoginAt: platformStaff.lastLoginAt,
  createdAt: platformStaff.createdAt,
};
