import { boolean, index, pgTable, text, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { users } from './users';

// scope: primary
export const sessions = pgTable(
  'Session',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    refreshTokenHash: text('refreshTokenHash').notNull().unique(),
    tokenId: uuid('tokenId').unique(),
    familyId: uuid('familyId'),
    rotatedAt: ts('rotatedAt'),
    replacedBy: uuid('replacedBy'),
    replacedBySessionId: uuid('replacedBySessionId').references((): AnyPgColumn => sessions.id, {
      onDelete: 'set null',
    }),
    deviceName: text('deviceName'),
    country: text('country'),
    city: text('city'),
    userAgent: text('userAgent'),
    ipAddress: text('ipAddress'),
    deviceType: text('deviceType'),
    isRevoked: boolean('isRevoked').notNull().default(false),
    revokedAt: ts('revokedAt'),
    revokedReason: text('revokedReason'),
    lastActiveAt: ts('lastActiveAt').notNull().defaultNow(),
    expiresAt: ts('expiresAt').notNull(),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('Session_userId_isRevoked_idx').on(table.userId, table.isRevoked),
    index('Session_familyId_idx').on(table.familyId),
    index('Session_expiresAt_idx').on(table.expiresAt),
  ],
);

export type SessionRecord = typeof sessions.$inferSelect;
export type NewSessionRecord = typeof sessions.$inferInsert;
