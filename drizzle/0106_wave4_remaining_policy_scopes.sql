ALTER TABLE "TenantInvitation" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ApiKey" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "ApiKey" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "ChatChannel" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "ChatChannel" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "ChatChannel" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "WebhookEndpoint_tenant_id_unique" ON "WebhookEndpoint" USING btree ("tenantId","id");--> statement-breakpoint
CREATE UNIQUE INDEX "SupportTicket_tenant_id_unique" ON "SupportTicket" USING btree ("tenantId","id");--> statement-breakpoint
CREATE UNIQUE INDEX "WhatsAppMessage_tenant_id_unique" ON "WhatsAppMessage" USING btree ("tenantId","id");--> statement-breakpoint
CREATE UNIQUE INDEX "WhatsAppMessageAttachment_tenant_storage_unique" ON "WhatsAppMessageAttachment" USING btree ("tenantId","storageKey");--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD CONSTRAINT "TenantInvitation_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD CONSTRAINT "TenantInvitation_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_tenant_template_fk" FOREIGN KEY ("tenantId","templateId") REFERENCES "public"."EmailTemplate"("tenantId","id") ON DELETE set null ("templateId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD CONSTRAINT "EmailSuppression_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD CONSTRAINT "EmailSuppression_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD CONSTRAINT "EmailSuppression_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailSuppression" ADD CONSTRAINT "EmailSuppression_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_tenant_endpoint_fk" FOREIGN KEY ("tenantId","endpointId") REFERENCES "public"."WebhookEndpoint"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ADD CONSTRAINT "OnboardingProgress_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportTicketMessage" ADD CONSTRAINT "SupportTicketMessage_tenant_ticket_fk" FOREIGN KEY ("tenantId","ticketId") REFERENCES "public"."SupportTicket"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ChatChannel" ADD CONSTRAINT "ChatChannel_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ChatChannel" ADD CONSTRAINT "ChatChannel_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ChatChannel" ADD CONSTRAINT "ChatChannel_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppMessageAttachment" ADD CONSTRAINT "WhatsAppMessageAttachment_tenant_message_fk" FOREIGN KEY ("tenantId","messageId") REFERENCES "public"."WhatsAppMessage"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "TenantInvitation_tenant_department_idx" ON "TenantInvitation" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "TenantInvitation_tenant_shift_idx" ON "TenantInvitation" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "EmailMessage_tenant_creator_idx" ON "EmailMessage" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "EmailMessage_tenant_department_idx" ON "EmailMessage" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "EmailMessage_tenant_shift_idx" ON "EmailMessage" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "EmailSuppression_tenant_creator_idx" ON "EmailSuppression" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "EmailSuppression_tenant_department_idx" ON "EmailSuppression" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "EmailSuppression_tenant_shift_idx" ON "EmailSuppression" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "ApiKey_tenant_creator_idx" ON "ApiKey" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "ApiKey_tenant_department_idx" ON "ApiKey" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "ApiKey_tenant_shift_idx" ON "ApiKey" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "WebhookEndpoint_tenant_creator_idx" ON "WebhookEndpoint" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "WebhookEndpoint_tenant_department_idx" ON "WebhookEndpoint" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "WebhookEndpoint_tenant_shift_idx" ON "WebhookEndpoint" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "OnboardingProgress_tenant_updater_idx" ON "OnboardingProgress" USING btree ("tenantId","updatedByMemberId");--> statement-breakpoint
CREATE INDEX "SupportTicket_tenant_creator_idx" ON "SupportTicket" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "SupportTicket_tenant_department_idx" ON "SupportTicket" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "SupportTicket_tenant_shift_idx" ON "SupportTicket" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "ChatChannel_tenant_creator_idx" ON "ChatChannel" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "ChatChannel_tenant_department_idx" ON "ChatChannel" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "ChatChannel_tenant_shift_idx" ON "ChatChannel" USING btree ("tenantId","shiftId");