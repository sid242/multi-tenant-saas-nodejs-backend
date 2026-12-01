# Tenant column audit

Generated 2026-12-01 from a migrated local fixture database.

This is a schema inventory, not proof that all requests or workers enforce RLS.

Platform/control-plane tables intentionally have different isolation rules. Nullable shared role/group/policy ownership requires explicit global-scope validation.

| Table                           | Column    | Ownership               | Nullable | RLS enabled | Leading tenant index |
| ------------------------------- | --------- | ----------------------- | -------- | ----------- | -------------------- |
| ActivityFeed                    | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| Address                         | tenantId  | Tenant/shared catalogue | Yes      | Yes         | Yes                  |
| ApiKey                          | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| AppRole                         | tenantId  | Tenant/shared catalogue | Yes      | Yes         | Yes                  |
| AuditLog                        | tenantId  | Tenant/shared catalogue | Yes      | Yes         | Yes                  |
| AuditRetentionRun               | tenantId  | Control plane           | Yes      | No          | No                   |
| ChatChannel                     | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ChatChannelMember               | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ChatMessage                     | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ChatMessageAttachment           | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ChatMessageMention              | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ChatMessageReaction             | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ConsentRecord                   | tenantId  | Control plane           | Yes      | No          | No                   |
| DataExportRequest               | tenantId  | Control plane           | Yes      | No          | Yes                  |
| EmailMessage                    | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| EmailSuppression                | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| EmailTemplate                   | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| EmailTemplateVersion            | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| FeedbackItem                    | tenantId  | Control plane           | Yes      | No          | Yes                  |
| File                            | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| FileFolder                      | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| FileShare                       | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| FileVersion                     | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| GroupPolicy                     | tenantId  | Control plane           | Yes      | No          | Yes                  |
| Invoice                         | tenantId  | Control plane           | No       | Yes         | Yes                  |
| Lead                            | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| MaintenanceConfig               | tenantId  | Control plane           | Yes      | No          | Yes                  |
| Notification                    | tenantId  | Control plane           | Yes      | No          | Yes                  |
| NotificationPreference          | tenantId  | Control plane           | Yes      | No          | No                   |
| OnboardingProgress              | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| OutboxEvent                     | tenantId  | Tenant/shared catalogue | Yes      | Yes         | Yes                  |
| Payment                         | tenantId  | Control plane           | No       | No          | Yes                  |
| PlatformAuditLog                | tenantId  | Control plane           | Yes      | No          | Yes                  |
| PlatformSupportSession          | tenantId  | Control plane           | No       | No          | Yes                  |
| PlatformWhatsAppAccountRegistry | tenantId  | Control plane           | No       | No          | Yes                  |
| Policy                          | tenantId  | Control plane           | Yes      | No          | Yes                  |
| Refund                          | tenantId  | Control plane           | No       | No          | Yes                  |
| ReportDefinition                | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| ReportRun                       | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| RolePolicy                      | tenantId  | Control plane           | Yes      | No          | Yes                  |
| Subscription                    | tenantId  | Control plane           | No       | Yes         | Yes                  |
| SubscriptionChange              | tenantId  | Control plane           | No       | No          | Yes                  |
| SubscriptionEvent               | tenantId  | Control plane           | No       | Yes         | Yes                  |
| SupportAccessApproval           | tenantId  | Control plane           | No       | No          | Yes                  |
| SupportTicket                   | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| SupportTicketMessage            | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| TenantAuditPolicy               | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantBranding                  | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantDbOperation               | tenantId  | Control plane           | No       | No          | Yes                  |
| TenantEmailConfig               | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantEntitlementOverride       | tenantId  | Control plane           | No       | No          | Yes                  |
| TenantInvitation                | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantLegalHold                 | tenantId  | Control plane           | No       | No          | Yes                  |
| TenantMember                    | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantMemberRole                | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantModule                    | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| TenantSecurityPolicy            | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| TenantSetting                   | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| TenantSlugHistory               | tenantId  | Control plane           | No       | No          | Yes                  |
| TenantSsoDomain                 | tenantId  | Control plane           | No       | Yes         | Yes                  |
| TenantTombstone                 | tenantId  | Control plane           | No       | No          | Yes                  |
| TenantUsageRecord               | tenantId  | Control plane           | No       | No          | Yes                  |
| UsageDaily                      | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| UsageEvent                      | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| UserGroup                       | tenantId  | Tenant/shared catalogue | Yes      | Yes         | Yes                  |
| UserGroupMember                 | tenantId  | Tenant/shared catalogue | Yes      | Yes         | Yes                  |
| UserLoginEvent                  | tenantId  | Control plane           | Yes      | No          | Yes                  |
| UserSsoIdentity                 | tenantId  | Control plane           | No       | Yes         | Yes                  |
| WebhookDelivery                 | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| WebhookEndpoint                 | tenantId  | Tenant/shared catalogue | No       | Yes         | Yes                  |
| WhatsAppBusinessAccount         | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppCampaign                | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppCampaignRecipient       | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppContact                 | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppContactConsent          | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppConversation            | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppMessage                 | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppMessageAttachment       | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppPhoneNumber             | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppScheduledMessage        | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppTemplate                | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| WhatsAppUsageRecord             | tenantId  | Tenant/shared catalogue | No       | No          | Yes                  |
| tenant_scim_tokens              | tenant_id | Tenant/shared catalogue | No       | Yes         | No                   |
| tenant_secrets                  | tenant_id | Control plane           | No       | No          | Yes                  |
| tenant_sso_configs              | tenant_id | Tenant/shared catalogue | No       | Yes         | Yes                  |

Missing RLS or leading indexes on tenant-owned tables remain implementation work. Review the table registry and migration acceptance criteria before changing control-plane tables.
