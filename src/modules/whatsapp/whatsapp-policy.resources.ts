import { whatsAppBusinessAccounts } from '@/db/schema/whatsapp/accounts';
import { whatsAppCampaigns } from '@/db/schema/whatsapp/campaigns';
import { whatsAppContacts } from '@/db/schema/whatsapp/contacts';
import { whatsAppConversations } from '@/db/schema/whatsapp/conversations';
import { whatsAppTemplates } from '@/db/schema/whatsapp/templates';
import { whatsAppUsageRecords } from '@/db/schema/whatsapp/usage';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const whatsAppContactResource = definePolicyResource({
  table: whatsAppContacts,
  resource: 'whatsapp-contacts',
  displayName: 'WhatsApp contacts and consent',
  description: 'Contact scope also governs consent records and delivery source access',
  actions: ['read', 'create', 'update-consent', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'phoneNumber',
    'displayName',
  ],
});
export const whatsAppAccountResource = definePolicyResource({
  table: whatsAppBusinessAccounts,
  resource: 'whatsapp-accounts',
  displayName: 'WhatsApp accounts and numbers',
  description: 'Scoped business account connections and their phone numbers',
  actions: ['read', 'create', 'update', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'wabaId',
    'connectionStatus',
  ],
});
export const whatsAppUsageResource = definePolicyResource({
  table: whatsAppUsageRecords,
  resource: 'whatsapp-usage',
  displayName: 'WhatsApp usage',
  description: 'Usage records and currency/category aggregates with inherited message visibility',
  actions: ['read', '*'],
  attributes: [
    'id',
    'tenantId',
    'wabaId',
    'phoneNumberId',
    'recipientCountry',
    'templateCategory',
    'currency',
    'deliveryStatus',
  ],
});
export const whatsAppConversationResource = definePolicyResource({
  table: whatsAppConversations,
  resource: 'whatsapp-conversations',
  displayName: 'WhatsApp conversations',
  description: 'Inbox conversations and inherited message history',
  actions: ['read', 'reply', 'assign', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'assignedMemberId',
    'departmentId',
    'shiftId',
    'status',
    'contactId',
    'phoneNumberId',
  ],
});

export const whatsAppTemplateResource = definePolicyResource({
  table: whatsAppTemplates,
  resource: 'whatsapp-templates',
  displayName: 'WhatsApp templates',
  description: 'Scoped WhatsApp template administration',
  actions: ['read', 'create', 'update', 'delete', 'submit', 'sync', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'status',
    'category',
    'language',
  ],
});

export const whatsAppCampaignResource = definePolicyResource({
  table: whatsAppCampaigns,
  resource: 'whatsapp-campaigns',
  displayName: 'WhatsApp campaigns',
  description: 'Scoped campaign drafts and execution',
  actions: ['read', 'create', 'manage', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'status',
    'templateId',
    'phoneNumberId',
  ],
});
