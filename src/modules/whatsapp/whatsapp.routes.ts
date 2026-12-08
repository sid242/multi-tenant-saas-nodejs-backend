import { Router } from 'express';

import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';
import {
  requirePolicyReadContext,
  requireResourcePolicy,
} from '@/modules/access/pbac/context/pbac.resource-scope';

import * as accountController from './controllers/whatsapp-account.controller';
import * as campaignController from './controllers/whatsapp-campaign.controller';
import * as contactController from './controllers/whatsapp-contact.controller';
import * as convController from './controllers/whatsapp-conversation.controller';
import * as messageController from './controllers/whatsapp-message.controller';
import * as templateController from './controllers/whatsapp-template.controller';
import * as usageController from './controllers/whatsapp-usage.controller';
import {
  completeOnboardingSchema,
  contactConsentSchema,
  conversationAssignmentSchema,
  conversationReplySchema,
  createCampaignSchema,
  createContactSchema,
  createTemplateSchema,
  downloadWhatsAppAttachmentQuerySchema,
  listContactsSchema,
  listConversationsSchema,
  listMessagesSchema,
  listTemplatesSchema,
  onboardingSessionSchema,
  presignWhatsAppAttachmentSchema,
  scheduleCampaignSchema,
  sendMediaMessageSchema,
  sendTemplateMessageSchema,
  sendTextMessageSchema,
  updatePhoneNumberSchema,
  updateTemplateSchema,
  whatsAppAccountIdParamsSchema,
  whatsAppAttachmentParamsSchema,
  whatsAppIdParamsSchema,
  whatsAppPaginationSchema,
} from './validators/whatsapp.dto';
import { WHATSAPP_PERMISSIONS } from './whatsapp.permissions';
import {
  checkWhatsAppOnboardingScope,
  requireWhatsAppAccountManage,
  requireWhatsAppAccountRead,
  requireWhatsAppAccountTarget,
  requireWhatsAppAttachmentPresignPolicy,
  requireWhatsAppCampaignPolicy,
  requireWhatsAppContactPolicy,
  requireWhatsAppConversationPolicy,
  requireWhatsAppOnboarding,
  requireWhatsAppOutboundPolicy,
  requireWhatsAppPhoneTarget,
  requireWhatsAppTemplatePolicy,
} from './whatsapp.policy';

const router = Router();

// Apply Authentication and Tenant Resolution
router.use(requireAuth);
router.use(requireTenant);
router.use(requirePolicyReadContext);
router.use('/templates', requireWhatsAppTemplatePolicy);
router.use('/campaigns', requireWhatsAppCampaignPolicy);
router.use('/conversations', requireWhatsAppConversationPolicy);
router.use('/contacts', requireWhatsAppContactPolicy);

router.get(
  '/overview',
  requirePermission(WHATSAPP_PERMISSIONS.CONVERSATION_READ),
  requireResourcePolicy({ resource: 'whatsapp-conversations', action: 'read' }),
  convController.getOverview,
);

// --- Accounts & Onboarding ---
router.get(
  '/accounts',
  requirePermission(WHATSAPP_PERMISSIONS.ACCOUNT_READ),
  requireWhatsAppAccountRead,
  accountController.getAccount,
);
router.post(
  '/onboarding/session',
  requirePermission(WHATSAPP_PERMISSIONS.ACCOUNT_MANAGE),
  validate({ body: onboardingSessionSchema }),
  requireWhatsAppOnboarding,
  accountController.createOnboardingSession,
);
router.post(
  '/onboarding/complete',
  requirePermission(WHATSAPP_PERMISSIONS.ACCOUNT_MANAGE),
  validate({ body: completeOnboardingSchema }),
  requireWhatsAppOnboarding,
  checkWhatsAppOnboardingScope,
  accountController.completeOnboarding,
);
router.delete(
  '/accounts/:accountId',
  requirePermission(WHATSAPP_PERMISSIONS.ACCOUNT_MANAGE),
  validate({ params: whatsAppAccountIdParamsSchema }),
  requireWhatsAppAccountTarget,
  accountController.disconnectAccount,
);
router.post(
  '/accounts/refresh',
  requirePermission(WHATSAPP_PERMISSIONS.ACCOUNT_MANAGE),
  requireWhatsAppAccountManage,
  accountController.refreshAccount,
);

// --- Phone Numbers ---
router.get(
  '/phone-numbers',
  requirePermission(WHATSAPP_PERMISSIONS.PHONE_NUMBER_READ),
  requireWhatsAppAccountRead,
  accountController.listPhoneNumbers,
);
router.patch(
  '/phone-numbers/:id',
  requirePermission(WHATSAPP_PERMISSIONS.PHONE_NUMBER_MANAGE),
  validate({ body: updatePhoneNumberSchema }),
  validate({ params: whatsAppIdParamsSchema }),
  requireWhatsAppPhoneTarget,
  accountController.updatePhoneNumber,
);

// --- Templates ---
router.get(
  '/templates',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_READ),
  validate({ query: listTemplatesSchema }),
  templateController.listTemplates,
);
router.post(
  '/templates',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_WRITE),
  validate({ body: createTemplateSchema }),
  templateController.createTemplate,
);
router.get(
  '/templates/:id',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_READ),
  templateController.getTemplate,
);
router.patch(
  '/templates/:id',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_WRITE),
  validate({ body: updateTemplateSchema }),
  templateController.updateTemplate,
);
router.post(
  '/templates/:id/submit',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_SUBMIT),
  templateController.submitTemplate,
);
router.post(
  '/templates/sync',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_WRITE),
  templateController.syncTemplates,
);
router.delete(
  '/templates/:id',
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_DELETE),
  templateController.deleteTemplate,
);

// --- Outbound Messages ---
router.post(
  '/messages/attachments/presign',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_SEND),
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ body: presignWhatsAppAttachmentSchema }),
  requireWhatsAppAttachmentPresignPolicy,
  messageController.presignAttachment,
);
router.post(
  '/messages/template',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_SEND),
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ body: sendTemplateMessageSchema }),
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_READ),
  requireWhatsAppOutboundPolicy,
  messageController.sendTemplateMessage,
);
router.post(
  '/messages/text',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_SEND),
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ body: sendTextMessageSchema }),
  requireWhatsAppOutboundPolicy,
  messageController.sendTextMessage,
);
router.post(
  '/messages/media',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_SEND),
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ body: sendMediaMessageSchema }),
  requireWhatsAppOutboundPolicy,
  messageController.sendMediaMessage,
);
router.get(
  '/messages',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_READ),
  validate({ query: listMessagesSchema }),
  messageController.listMessages,
);
router.get(
  '/messages/:id',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_READ),
  validate({ params: whatsAppIdParamsSchema }),
  messageController.getMessage,
);
router.get(
  '/messages/:id/attachments',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_READ),
  validate({ params: whatsAppIdParamsSchema }),
  messageController.listMessageAttachments,
);
router.get(
  '/messages/:id/attachments/:attachmentId/download',
  requirePermission(WHATSAPP_PERMISSIONS.MESSAGE_READ),
  validate({
    params: whatsAppAttachmentParamsSchema,
    query: downloadWhatsAppAttachmentQuerySchema,
  }),
  messageController.downloadMessageAttachment,
);

// --- Contacts & Consent ---
router.get(
  '/contacts',
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ query: listContactsSchema }),
  contactController.listContacts,
);
router.post(
  '/contacts',
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_MANAGE),
  validate({ body: createContactSchema }),
  contactController.createContact,
);
router.get(
  '/contacts/:id',
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ params: whatsAppIdParamsSchema }),
  contactController.getContact,
);
router.patch(
  '/contacts/:id/consent',
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_MANAGE),
  validate({ params: whatsAppIdParamsSchema }),
  validate({ body: contactConsentSchema }),
  contactController.updateConsent,
);

// --- Customer Conversations & Inbox ---
router.get(
  '/conversations',
  requirePermission(WHATSAPP_PERMISSIONS.CONVERSATION_READ),
  validate({ query: listConversationsSchema }),
  convController.listConversations,
);
router.get(
  '/conversations/:id/messages',
  requirePermission(WHATSAPP_PERMISSIONS.CONVERSATION_READ),
  validate({ query: whatsAppPaginationSchema }),
  convController.getConversationMessages,
);
router.post(
  '/conversations/:id/reply',
  requirePermission(WHATSAPP_PERMISSIONS.CONVERSATION_REPLY),
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  validate({ body: conversationReplySchema }),
  convController.replyToConversation,
);
router.patch(
  '/conversations/:id/assignment',
  requirePermission(WHATSAPP_PERMISSIONS.CONVERSATION_ASSIGN),
  validate({ body: conversationAssignmentSchema }),
  convController.assignConversation,
);

// --- Broadcast Campaigns ---
router.get(
  '/campaigns',
  requirePermission(WHATSAPP_PERMISSIONS.CAMPAIGN_READ),
  campaignController.listCampaigns,
);
router.post(
  '/campaigns',
  requirePermission(WHATSAPP_PERMISSIONS.CAMPAIGN_WRITE),
  requirePermission(WHATSAPP_PERMISSIONS.CONTACT_READ),
  requirePermission(WHATSAPP_PERMISSIONS.TEMPLATE_READ),
  validate({ body: createCampaignSchema }),
  campaignController.createCampaign,
);
router.get(
  '/campaigns/:id',
  requirePermission(WHATSAPP_PERMISSIONS.CAMPAIGN_READ),
  campaignController.getCampaign,
);
router.post(
  '/campaigns/:id/schedule',
  requirePermission(WHATSAPP_PERMISSIONS.CAMPAIGN_MANAGE),
  validate({ body: scheduleCampaignSchema }),
  campaignController.scheduleCampaign,
);
router.post(
  '/campaigns/:id/cancel',
  requirePermission(WHATSAPP_PERMISSIONS.CAMPAIGN_MANAGE),
  campaignController.cancelCampaign,
);

// --- Usage & Billing Analytics ---
router.get(
  '/usage/summary',
  requirePermission(WHATSAPP_PERMISSIONS.USAGE_READ),
  requireResourcePolicy({ resource: 'whatsapp-usage', action: 'read' }),
  usageController.getUsageSummary,
);
router.get(
  '/usage/messages',
  requirePermission(WHATSAPP_PERMISSIONS.USAGE_READ),
  validate({ query: whatsAppPaginationSchema }),
  requireResourcePolicy({ resource: 'whatsapp-usage', action: 'read' }),
  usageController.listUsageMessages,
);

export default router;
