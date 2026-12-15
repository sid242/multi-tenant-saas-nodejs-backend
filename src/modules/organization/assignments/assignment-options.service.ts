import { and, desc, eq, getTableColumns, ilike, isNull, or } from 'drizzle-orm';

import {
  addresses,
  apiKeys,
  chatChannels,
  emailTemplates,
  fileFolders,
  files,
  leads,
  reportDefinitions,
  supportTickets,
  userGroups,
  webhookEndpoints,
  whatsAppBusinessAccounts,
  whatsAppCampaigns,
  whatsAppContacts,
  whatsAppConversations,
  whatsAppTemplates,
} from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { escapeLike } from '@/lib/utils';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';

import type { AssignmentEntityType } from './assignment-targets';

export interface AssignmentRecordOption {
  id: string;
  label: string;
  subtitle?: string | null;
}

/**
 * Lists PBAC-scoped record options for a given assignment target type.
 */
export async function listAssignmentRecordOptions(
  tenantId: string,
  entityType: AssignmentEntityType,
  search?: string,
  limit = 50,
): Promise<AssignmentRecordOption[]> {
  const exec = tenantDb();
  const cappedLimit = Math.min(100, Math.max(1, limit));
  const term = search?.trim();
  const pattern = term ? `%${escapeLike(term)}%` : undefined;

  switch (entityType) {
    case 'Lead': {
      const policyWhere = await resourcePolicyWhere(tenantId, 'leads', getTableColumns(leads));
      const rows = await exec
        .select({
          id: leads.id,
          name: leads.name,
          email: leads.email,
          company: leads.company,
        })
        .from(leads)
        .where(
          and(
            eq(leads.tenantId, tenantId),
            policyWhere,
            pattern
              ? or(
                  ilike(leads.name, pattern),
                  ilike(leads.email, pattern),
                  ilike(leads.company, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(desc(leads.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.name,
        subtitle: [r.email, r.company].filter(Boolean).join(' · ') || null,
      }));
    }

    case 'files': {
      const policyWhere = await resourcePolicyWhere(tenantId, 'files', getTableColumns(files));
      const rows = await exec
        .select({ id: files.id, filename: files.filename, contentType: files.contentType })
        .from(files)
        .where(
          and(
            eq(files.tenantId, tenantId),
            isNull(files.deletedAt),
            policyWhere,
            pattern ? ilike(files.filename, pattern) : undefined,
          ),
        )
        .orderBy(desc(files.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.filename, subtitle: r.contentType }));
    }

    case 'file-folders': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'files',
        getTableColumns(fileFolders),
      );
      const rows = await exec
        .select({ id: fileFolders.id, name: fileFolders.name })
        .from(fileFolders)
        .where(
          and(
            eq(fileFolders.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(fileFolders.name, pattern) : undefined,
          ),
        )
        .orderBy(desc(fileFolders.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name }));
    }

    case 'groups': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'groups',
        getTableColumns(userGroups),
      );
      const rows = await exec
        .select({ id: userGroups.id, name: userGroups.name, slug: userGroups.slug })
        .from(userGroups)
        .where(
          and(
            eq(userGroups.tenantId, tenantId),
            eq(userGroups.scope, 'TENANT'),
            isNull(userGroups.archivedAt),
            policyWhere,
            pattern
              ? or(ilike(userGroups.name, pattern), ilike(userGroups.slug, pattern))
              : undefined,
          ),
        )
        .orderBy(desc(userGroups.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name, subtitle: r.slug }));
    }

    case 'addresses': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'addresses',
        getTableColumns(addresses),
      );
      const rows = await exec
        .select({
          id: addresses.id,
          label: addresses.label,
          line1: addresses.line1,
          localityName: addresses.localityName,
        })
        .from(addresses)
        .where(
          and(
            eq(addresses.tenantId, tenantId),
            isNull(addresses.deletedAt),
            policyWhere,
            pattern
              ? or(ilike(addresses.label, pattern), ilike(addresses.line1, pattern))
              : undefined,
          ),
        )
        .orderBy(desc(addresses.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.label ? `${r.label} — ${r.line1}` : r.line1,
        subtitle: r.localityName,
      }));
    }

    case 'reports': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'reports',
        getTableColumns(reportDefinitions),
      );
      const rows = await exec
        .select({
          id: reportDefinitions.id,
          name: reportDefinitions.name,
          type: reportDefinitions.type,
        })
        .from(reportDefinitions)
        .where(
          and(
            eq(reportDefinitions.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(reportDefinitions.name, pattern) : undefined,
          ),
        )
        .orderBy(desc(reportDefinitions.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name, subtitle: r.type }));
    }

    case 'email-templates': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'email-templates',
        getTableColumns(emailTemplates),
      );
      const rows = await exec
        .select({ id: emailTemplates.id, name: emailTemplates.name, slug: emailTemplates.slug })
        .from(emailTemplates)
        .where(
          and(
            eq(emailTemplates.tenantId, tenantId),
            policyWhere,
            pattern
              ? or(ilike(emailTemplates.name, pattern), ilike(emailTemplates.slug, pattern))
              : undefined,
          ),
        )
        .orderBy(desc(emailTemplates.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name, subtitle: r.slug }));
    }

    case 'support-tickets': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'support-tickets',
        getTableColumns(supportTickets),
      );
      const rows = await exec
        .select({
          id: supportTickets.id,
          ticketRef: supportTickets.ticketRef,
          subject: supportTickets.subject,
        })
        .from(supportTickets)
        .where(
          and(
            eq(supportTickets.tenantId, tenantId),
            policyWhere,
            pattern
              ? or(ilike(supportTickets.subject, pattern), ilike(supportTickets.ticketRef, pattern))
              : undefined,
          ),
        )
        .orderBy(desc(supportTickets.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.subject,
        subtitle: r.ticketRef,
      }));
    }

    case 'chat': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'chat',
        getTableColumns(chatChannels),
      );
      const rows = await exec
        .select({ id: chatChannels.id, name: chatChannels.name, type: chatChannels.type })
        .from(chatChannels)
        .where(
          and(
            eq(chatChannels.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(chatChannels.name, pattern) : undefined,
          ),
        )
        .orderBy(desc(chatChannels.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.name || `Channel ${r.id.slice(0, 8)}`,
        subtitle: r.type,
      }));
    }

    case 'api-keys': {
      const policyWhere = await resourcePolicyWhere(tenantId, 'api-keys', getTableColumns(apiKeys));
      const rows = await exec
        .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix })
        .from(apiKeys)
        .where(
          and(
            eq(apiKeys.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(apiKeys.name, pattern) : undefined,
          ),
        )
        .orderBy(desc(apiKeys.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name, subtitle: `${r.prefix}…` }));
    }

    case 'webhooks': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'webhooks',
        getTableColumns(webhookEndpoints),
      );
      const rows = await exec
        .select({
          id: webhookEndpoints.id,
          url: webhookEndpoints.url,
          description: webhookEndpoints.description,
        })
        .from(webhookEndpoints)
        .where(
          and(
            eq(webhookEndpoints.tenantId, tenantId),
            policyWhere,
            pattern
              ? or(
                  ilike(webhookEndpoints.url, pattern),
                  ilike(webhookEndpoints.description, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(desc(webhookEndpoints.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.description || r.url,
        subtitle: r.description ? r.url : null,
      }));
    }

    case 'whatsapp-accounts': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'whatsapp-accounts',
        getTableColumns(whatsAppBusinessAccounts),
      );
      const rows = await exec
        .select({
          id: whatsAppBusinessAccounts.id,
          displayName: whatsAppBusinessAccounts.displayName,
          wabaId: whatsAppBusinessAccounts.wabaId,
        })
        .from(whatsAppBusinessAccounts)
        .where(
          and(
            eq(whatsAppBusinessAccounts.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(whatsAppBusinessAccounts.displayName, pattern) : undefined,
          ),
        )
        .orderBy(desc(whatsAppBusinessAccounts.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.displayName, subtitle: r.wabaId }));
    }

    case 'whatsapp-contacts': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'whatsapp-contacts',
        getTableColumns(whatsAppContacts),
      );
      const rows = await exec
        .select({
          id: whatsAppContacts.id,
          displayName: whatsAppContacts.displayName,
          phoneNumber: whatsAppContacts.phoneNumber,
        })
        .from(whatsAppContacts)
        .where(
          and(
            eq(whatsAppContacts.tenantId, tenantId),
            policyWhere,
            pattern
              ? or(
                  ilike(whatsAppContacts.displayName, pattern),
                  ilike(whatsAppContacts.phoneNumber, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(desc(whatsAppContacts.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.displayName || r.phoneNumber,
        subtitle: r.displayName ? r.phoneNumber : null,
      }));
    }

    case 'whatsapp-templates': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'whatsapp-templates',
        getTableColumns(whatsAppTemplates),
      );
      const rows = await exec
        .select({
          id: whatsAppTemplates.id,
          name: whatsAppTemplates.name,
          language: whatsAppTemplates.language,
        })
        .from(whatsAppTemplates)
        .where(
          and(
            eq(whatsAppTemplates.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(whatsAppTemplates.name, pattern) : undefined,
          ),
        )
        .orderBy(desc(whatsAppTemplates.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name, subtitle: r.language }));
    }

    case 'whatsapp-campaigns': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'whatsapp-campaigns',
        getTableColumns(whatsAppCampaigns),
      );
      const rows = await exec
        .select({ id: whatsAppCampaigns.id, name: whatsAppCampaigns.name })
        .from(whatsAppCampaigns)
        .where(
          and(
            eq(whatsAppCampaigns.tenantId, tenantId),
            policyWhere,
            pattern ? ilike(whatsAppCampaigns.name, pattern) : undefined,
          ),
        )
        .orderBy(desc(whatsAppCampaigns.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({ id: r.id, label: r.name }));
    }

    case 'whatsapp-conversations': {
      const policyWhere = await resourcePolicyWhere(
        tenantId,
        'whatsapp-conversations',
        getTableColumns(whatsAppConversations),
      );
      const rows = await exec
        .select({
          id: whatsAppConversations.id,
          status: whatsAppConversations.status,
          contactName: whatsAppContacts.displayName,
          phoneNumber: whatsAppContacts.phoneNumber,
        })
        .from(whatsAppConversations)
        .leftJoin(whatsAppContacts, eq(whatsAppConversations.contactId, whatsAppContacts.id))
        .where(
          and(
            eq(whatsAppConversations.tenantId, tenantId),
            policyWhere,
            pattern
              ? or(
                  ilike(whatsAppContacts.displayName, pattern),
                  ilike(whatsAppContacts.phoneNumber, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(desc(whatsAppConversations.createdAt))
        .limit(cappedLimit);
      return rows.map((r) => ({
        id: r.id,
        label: r.contactName || r.phoneNumber || `Conversation ${r.id.slice(0, 8)}`,
        subtitle: r.status,
      }));
    }
  }
}
