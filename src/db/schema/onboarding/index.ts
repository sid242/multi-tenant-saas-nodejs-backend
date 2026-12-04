import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { platformStaff } from '../platform/platform-staff';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

// -----------------------------------------------------------------------------
// Onboarding Progress (scope: tenant)
// -----------------------------------------------------------------------------
// scope: tenant
export const onboardingProgress = pgTable(
  'OnboardingProgress',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('userId').references(() => users.id, { onDelete: 'set null' }),
    updatedByMemberId: uuid('updatedByMemberId'),
    stepKey: text('stepKey').notNull(),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'COMPLETED' | 'SKIPPED'
    completedAt: ts('completedAt'),
    data: jsonb('data').default({}),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'OnboardingProgress_tenant_updater_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    index('OnboardingProgress_tenant_updater_idx').on(table.tenantId, table.updatedByMemberId),
    uniqueIndex('OnboardingProgress_tenantId_stepKey_key').on(table.tenantId, table.stepKey),
    index('OnboardingProgress_tenantId_status_idx').on(table.tenantId, table.status),
    index('OnboardingProgress_userId_idx').on(table.userId),
    check(
      'OnboardingProgress_status_check',
      sql`${table.status} IN ('PENDING', 'COMPLETED', 'SKIPPED')`,
    ),
  ],
);

// -----------------------------------------------------------------------------
// Support Tickets (scope: tenant)
// -----------------------------------------------------------------------------
// scope: tenant
export const supportTickets = pgTable(
  'SupportTicket',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdByMemberId: uuid('createdByMemberId'),
    updatedByMemberId: uuid('updatedByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    ticketRef: text('ticketRef').notNull(),
    subject: text('subject').notNull(),
    description: text('description').notNull(),
    priority: text('priority').notNull().default('MEDIUM'), // 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
    status: text('status').notNull().default('OPEN'), // 'OPEN' | 'PENDING' | 'RESOLVED' | 'CLOSED'
    category: text('category').notNull().default('GENERAL'), // 'GENERAL' | 'BILLING' | 'TECHNICAL' | 'SECURITY'
    assigneeStaffId: uuid('assigneeStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    metadata: jsonb('metadata').default({}),
    resolvedAt: ts('resolvedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('SupportTicket_tenant_id_unique').on(table.tenantId, table.id),
    foreignKey({
      name: 'SupportTicket_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'SupportTicket_tenant_updater_fk',
      columns: [table.tenantId, table.updatedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'SupportTicket_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'SupportTicket_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('SupportTicket_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('SupportTicket_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('SupportTicket_tenant_shift_idx').on(table.tenantId, table.shiftId),
    uniqueIndex('SupportTicket_ticketRef_key').on(table.ticketRef),
    index('SupportTicket_tenantId_status_idx').on(table.tenantId, table.status),
    index('SupportTicket_userId_idx').on(table.userId),
    index('SupportTicket_assigneeStaffId_idx').on(table.assigneeStaffId),
    check(
      'SupportTicket_status_check',
      sql`${table.status} IN ('OPEN', 'PENDING', 'RESOLVED', 'CLOSED')`,
    ),
  ],
);

// -----------------------------------------------------------------------------
// Support Ticket Messages / Conversation (scope: tenant)
// -----------------------------------------------------------------------------
// scope: tenant
export const supportTicketMessages = pgTable(
  'SupportTicketMessage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketId: uuid('ticketId')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    senderType: text('senderType').notNull().default('USER'), // 'USER' | 'STAFF' | 'SYSTEM'
    senderId: uuid('senderId').notNull(),
    senderName: text('senderName'),
    message: text('message').notNull(),
    attachments: jsonb('attachments').default([]),
    isInternal: boolean('isInternal').notNull().default(false),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'SupportTicketMessage_tenant_ticket_fk',
      columns: [table.tenantId, table.ticketId],
      foreignColumns: [supportTickets.tenantId, supportTickets.id],
    }).onDelete('cascade'),
    index('SupportTicketMessage_ticketId_createdAt_idx').on(table.ticketId, table.createdAt),
    index('SupportTicketMessage_tenantId_idx').on(table.tenantId),
  ],
);

// -----------------------------------------------------------------------------
// User Feedback Items (scope: primary)
// -----------------------------------------------------------------------------
// scope: primary
export const feedbackItems = pgTable(
  'FeedbackItem',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'set null' }),
    userId: uuid('userId').references(() => users.id, { onDelete: 'set null' }),
    rating: integer('rating').notNull(), // 1 to 5
    category: text('category').notNull().default('GENERAL'), // 'GENERAL' | 'BUG' | 'FEATURE' | 'UI'
    comment: text('comment').notNull(),
    metadata: jsonb('metadata').default({}),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('FeedbackItem_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('FeedbackItem_userId_idx').on(table.userId),
    index('FeedbackItem_rating_idx').on(table.rating),
  ],
);
