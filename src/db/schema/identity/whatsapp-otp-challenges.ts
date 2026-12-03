import { index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { whatsAppOtpPurposeEnum } from '../enums';

// scope: primary
export const whatsAppOtpChallenges = pgTable(
  'WhatsAppOtpChallenge',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    phoneNumber: text('phoneNumber').notNull(),
    purpose: whatsAppOtpPurposeEnum('purpose').notNull(),
    codeHash: text('codeHash').notNull(),
    expiresAt: ts('expiresAt').notNull(),
    attemptCount: integer('attemptCount').notNull().default(0),
    maxAttempts: integer('maxAttempts').notNull().default(5),
    consumedAt: ts('consumedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('WhatsAppOtp_phone_purpose_created_idx').on(
      table.phoneNumber,
      table.purpose,
      table.createdAt,
    ),
    index('WhatsAppOtp_expiresAt_idx').on(table.expiresAt),
  ],
);

export type WhatsAppOtpChallengeRecord = typeof whatsAppOtpChallenges.$inferSelect;
export type NewWhatsAppOtpChallengeRecord = typeof whatsAppOtpChallenges.$inferInsert;
