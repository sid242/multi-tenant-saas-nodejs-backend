import { and, asc, desc, eq, getTableColumns, ilike, isNull, or, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import {
  departments,
  invoices,
  leads,
  shifts,
  supportTickets,
  whatsAppContacts,
  whatsAppTemplates,
} from '@/db/schema';
import { emailTemplates, files, roles, tenantMembers, userGroups, users } from '@/db/schema/index';
import { tenantDb } from '@/db/tenancy/context';
import { escapeLike } from '@/lib/utils';
import {
  resourcePolicyWhere,
  resourceRequest,
} from '@/modules/access/pbac/context/pbac.resource-scope';
import { filePolicyWhere } from '@/modules/files/files.policy';

import type { SearchItem } from './search.dto';

/**
 * Searches members.
 */
export async function searchMembers(
  tenantId: string,
  query: string,
  limit = 5,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;

  const rows = await tenantDb()
    .select({
      id: tenantMembers.id,
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      jobTitle: tenantMembers.jobTitle,
      department: tenantMembers.department,
      status: tenantMembers.status,
    })
    .from(tenantMembers)
    .innerJoin(users, eq(tenantMembers.userId, users.id))
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'members', getTableColumns(tenantMembers)),
        or(
          ilike(users.firstName, pattern),
          ilike(users.lastName, pattern),
          ilike(users.email, pattern),
          ilike(tenantMembers.jobTitle, pattern),
          ilike(tenantMembers.department, pattern),
        ),
      ),
    )
    .limit(limit);

  return rows.map((r) => ({
    id: `member-${r.id}`,
    title: [r.firstName, r.lastName].filter(Boolean).join(' ') || r.email,
    subtitle: [r.jobTitle, r.department, r.email].filter(Boolean).join(' · '),
    category: 'Members',
    href: `/team?search=${encodeURIComponent(r.email)}`,
    icon: 'user',
    metadata: {
      userId: r.userId,
      memberId: r.id,
      status: r.status,
    },
  }));
}

export async function searchLeads(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;
  const context = resourceRequest();
  const rows = await tenantDb()
    .select({ id: leads.id, name: leads.name, company: leads.company, status: leads.status })
    .from(leads)
    .where(
      and(
        eq(leads.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'leads', getTableColumns(leads)),
        context?.isSupportSession && context.supportSession?.scope !== 'FULL_ADMIN'
          ? eq(leads.isConfidential, false)
          : undefined,
        or(ilike(leads.name, pattern), ilike(leads.company, pattern), ilike(leads.email, pattern)),
      ),
    )
    .orderBy(desc(leads.createdAt), asc(leads.id))
    .limit(limit);
  return rows.map((row) => ({
    id: `lead-${row.id}`,
    title: row.name,
    subtitle: row.company,
    badge: row.status,
    category: 'Leads',
    href: `/leads?search=${encodeURIComponent(row.name)}`,
  }));
}

export async function searchInvoices(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const rows = await db
    .select({ id: invoices.id, number: invoices.invoiceNumber, status: invoices.status })
    .from(invoices)
    .where(
      and(
        eq(invoices.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'billing', getTableColumns(invoices)),
        ilike(invoices.invoiceNumber, `%${escapeLike(query)}%`),
      ),
    )
    .orderBy(asc(invoices.invoiceNumber))
    .limit(limit);
  return rows.map((row) => ({
    id: `invoice-${row.id}`,
    title: row.number,
    badge: row.status,
    category: 'Invoices',
    href: '/billing',
  }));
}

export async function searchDepartments(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;
  const rows = await tenantDb()
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(
      and(
        eq(departments.tenantId, tenantId),
        isNull(departments.deletedAt),
        await resourcePolicyWhere(tenantId, 'org', {
          ...getTableColumns(departments),
          targetType: sql`'Department'`,
        }),
        or(ilike(departments.name, pattern), ilike(departments.code, pattern)),
      ),
    )
    .orderBy(asc(departments.name))
    .limit(limit);
  return rows.map((row) => ({
    id: `department-${row.id}`,
    title: row.name,
    badge: 'Department',
    category: 'Organization',
    href: '/org',
  }));
}

export async function searchShifts(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const rows = await tenantDb()
    .select({ id: shifts.id, name: shifts.name })
    .from(shifts)
    .where(
      and(
        eq(shifts.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'org', {
          ...getTableColumns(shifts),
          targetType: sql`'Shift'`,
          code: sql`NULL`,
        }),
        ilike(shifts.name, `%${escapeLike(query)}%`),
      ),
    )
    .orderBy(asc(shifts.name))
    .limit(limit);
  return rows.map((row) => ({
    id: `shift-${row.id}`,
    title: row.name,
    badge: 'Shift',
    category: 'Organization',
    href: '/org',
  }));
}

export async function searchSupportTickets(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;
  const rows = await tenantDb()
    .select({
      id: supportTickets.id,
      ref: supportTickets.ticketRef,
      subject: supportTickets.subject,
      status: supportTickets.status,
    })
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'support-tickets', getTableColumns(supportTickets)),
        or(ilike(supportTickets.subject, pattern), ilike(supportTickets.ticketRef, pattern)),
      ),
    )
    .orderBy(desc(supportTickets.createdAt))
    .limit(limit);
  return rows.map((row) => ({
    id: `ticket-${row.id}`,
    title: row.subject,
    subtitle: row.ref,
    badge: row.status,
    category: 'Support',
    href: '/support',
  }));
}

export async function searchWhatsAppContacts(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;
  const rows = await tenantDb()
    .select({
      id: whatsAppContacts.id,
      name: whatsAppContacts.displayName,
      phone: whatsAppContacts.phoneNumber,
    })
    .from(whatsAppContacts)
    .where(
      and(
        eq(whatsAppContacts.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'whatsapp-contacts', getTableColumns(whatsAppContacts)),
        or(
          ilike(whatsAppContacts.displayName, pattern),
          ilike(whatsAppContacts.phoneNumber, pattern),
        ),
      ),
    )
    .orderBy(asc(whatsAppContacts.id))
    .limit(limit);
  return rows.map((row) => ({
    id: `wa-contact-${row.id}`,
    title: row.name || row.phone,
    badge: 'Contact',
    category: 'WhatsApp',
    href: '/settings/integrations/whatsapp',
  }));
}

export async function searchWhatsAppTemplates(
  tenantId: string,
  query: string,
  limit: number,
): Promise<SearchItem[]> {
  const rows = await tenantDb()
    .select({
      id: whatsAppTemplates.id,
      name: whatsAppTemplates.name,
      status: whatsAppTemplates.status,
    })
    .from(whatsAppTemplates)
    .where(
      and(
        eq(whatsAppTemplates.tenantId, tenantId),
        await resourcePolicyWhere(
          tenantId,
          'whatsapp-templates',
          getTableColumns(whatsAppTemplates),
        ),
        ilike(whatsAppTemplates.name, `%${escapeLike(query)}%`),
      ),
    )
    .orderBy(asc(whatsAppTemplates.name))
    .limit(limit);
  return rows.map((row) => ({
    id: `wa-template-${row.id}`,
    title: row.name,
    badge: row.status,
    category: 'WhatsApp',
    href: '/settings/integrations/whatsapp',
  }));
}

/**
 * Searches files.
 */
export async function searchFiles(
  tenantId: string,
  query: string,
  limit = 5,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;

  const rows = await tenantDb()
    .select({
      id: files.id,
      filename: files.filename,
      contentType: files.contentType,
      size: files.size,
    })
    .from(files)
    .where(
      and(
        eq(files.tenantId, tenantId),
        eq(files.status, 'UPLOADED'),
        isNull(files.deletedAt),
        await filePolicyWhere(tenantId),
        ilike(files.filename, pattern),
      ),
    )
    .limit(limit);

  return rows.map((r) => ({
    id: `file-${r.id}`,
    title: r.filename,
    subtitle: `${r.contentType} · ${r.size ? `${Math.round(r.size / 1024)} KB` : ''}`,
    category: 'Files',
    href: `/files?search=${encodeURIComponent(r.filename)}`,
    icon: 'file',
    metadata: {
      fileId: r.id,
      contentType: r.contentType,
    },
  }));
}

/**
 * Searches roles.
 */
export async function searchRoles(
  tenantId: string,
  query: string,
  limit = 5,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;

  const rows = await tenantDb()
    .select({
      id: roles.id,
      name: roles.name,
      description: roles.description,
      isSystem: roles.isSystem,
    })
    .from(roles)
    .where(
      and(
        or(eq(roles.tenantId, tenantId), isNull(roles.tenantId)),
        or(ilike(roles.name, pattern), ilike(roles.description, pattern)),
      ),
    )
    .limit(limit);

  return rows.map((r) => ({
    id: `role-${r.id}`,
    title: r.name,
    subtitle: r.description ?? (r.isSystem ? 'System built-in role' : 'Custom workspace role'),
    category: 'Roles',
    href: `/roles`,
    icon: 'shield',
    metadata: {
      roleId: r.id,
      isSystem: r.isSystem,
    },
  }));
}

/**
 * Searches groups.
 */
export async function searchGroups(
  tenantId: string,
  query: string,
  limit = 5,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;

  const rows = await tenantDb()
    .select({
      id: userGroups.id,
      name: userGroups.name,
      description: userGroups.description,
    })
    .from(userGroups)
    .where(
      and(
        eq(userGroups.tenantId, tenantId),
        isNull(userGroups.archivedAt),
        await resourcePolicyWhere(tenantId, 'groups', getTableColumns(userGroups)),
        or(ilike(userGroups.name, pattern), ilike(userGroups.description, pattern)),
      ),
    )
    .limit(limit);

  return rows.map((r) => ({
    id: `group-${r.id}`,
    title: r.name,
    subtitle: r.description ?? 'Workspace User Group',
    category: 'Groups',
    href: `/groups`,
    icon: 'users',
    metadata: {
      groupId: r.id,
    },
  }));
}

/**
 * Searches email templates.
 */
export async function searchEmailTemplates(
  tenantId: string,
  query: string,
  limit = 5,
): Promise<SearchItem[]> {
  const pattern = `%${escapeLike(query)}%`;

  const rows = await tenantDb()
    .select({
      id: emailTemplates.id,
      name: emailTemplates.name,
      slug: emailTemplates.slug,
      subject: emailTemplates.subject,
    })
    .from(emailTemplates)
    .where(
      and(
        eq(emailTemplates.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'email-templates', getTableColumns(emailTemplates)),
        or(
          ilike(emailTemplates.name, pattern),
          ilike(emailTemplates.slug, pattern),
          ilike(emailTemplates.subject, pattern),
        ),
      ),
    )
    .limit(limit);

  return rows.map((r) => ({
    id: `template-${r.id}`,
    title: r.name,
    subtitle: r.subject ? `Subject: ${r.subject}` : `Slug: ${r.slug}`,
    category: 'Templates',
    href: `/email-templates`,
    icon: 'mail',
    metadata: {
      templateId: r.id,
      slug: r.slug,
    },
  }));
}
