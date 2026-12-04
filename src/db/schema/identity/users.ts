import { isNull } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { userStatusEnum } from '../enums';

// scope: primary
export const users = pgTable(
  'User',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('passwordHash'),
    firstName: text('firstName').notNull().default(''),
    lastName: text('lastName').notNull().default(''),
    avatarUrl: text('avatarUrl'),
    status: userStatusEnum('status').notNull().default('PENDING_VERIFICATION'),
    authMethod: text('authMethod').notNull().default('PASSWORD'),

    // Verification details
    emailVerifiedAt: ts('emailVerifiedAt'),
    pendingEmail: text('pendingEmail'),
    phoneNumber: text('phoneNumber'),
    phoneVerifiedAt: ts('phoneVerifiedAt'),

    // Security & Lockout
    passwordChangedAt: ts('passwordChangedAt'),
    tokenVersion: integer('tokenVersion').default(0),
    failedLoginAttempts: integer('failedLoginAttempts').notNull().default(0),
    lockedUntil: ts('lockedUntil'),
    lastLoginAt: ts('lastLoginAt'),

    // Two-Factor Authentication
    twoFactorSecret: text('twoFactorSecret'), // AES-256-GCM encrypted TOTP secret (null = 2FA disabled)
    twoFactorEnabledAt: ts('twoFactorEnabledAt'),
    twoFactorRecoveryCodes: jsonb('twoFactorRecoveryCodes').$type<string[]>(), // bcrypt-hashed single-use recovery codes

    // Profile & Preferences
    locale: text('locale').default('en'),
    timezone: text('timezone').default('UTC'),
    dateFormat: text('dateFormat').default('YYYY-MM-DD'),
    lastPasswordResetAt: ts('lastPasswordResetAt'),
    termsAcceptedAt: ts('termsAcceptedAt'),
    termsVersion: text('termsVersion'),
    marketingOptIn: boolean('marketingOptIn').default(false),
    lastSeenAt: ts('lastSeenAt'),

    // Soft delete & timestamps
    deletedAt: ts('deletedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('User_email_active_unique').on(table.email).where(isNull(table.deletedAt)),
    index('User_status_idx').on(table.status),
    index('User_createdAt_idx').on(table.createdAt),
    index('User_deletedAt_idx').on(table.deletedAt),
  ],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export const publicUser = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  avatarUrl: users.avatarUrl,
  status: users.status,
  emailVerifiedAt: users.emailVerifiedAt,
  phoneNumber: users.phoneNumber,
  phoneVerifiedAt: users.phoneVerifiedAt,
  twoFactorEnabledAt: users.twoFactorEnabledAt,
  locale: users.locale,
  timezone: users.timezone,
  dateFormat: users.dateFormat,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
};

export type PublicUser = {
  id: string;
  email: string;
  firstName: string;
  lastName?: string | null;
  avatarUrl?: string | null;
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  emailVerifiedAt: Date | null;
  phoneNumber?: string | null;
  phoneVerifiedAt?: Date | null;
  twoFactorEnabledAt?: Date | null;
  locale?: string | null;
  timezone?: string | null;
  dateFormat?: string | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
};
