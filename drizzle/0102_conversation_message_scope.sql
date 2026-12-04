ALTER TABLE "WhatsAppConversation" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "WhatsAppConversation_tenant_id_unique" ON "WhatsAppConversation" USING btree ("tenantId","id");--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_tenant_actor_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_tenant_contact_fk" FOREIGN KEY ("tenantId","contactId") REFERENCES "public"."WhatsAppContact"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenant_conversation_fk" FOREIGN KEY ("tenantId","conversationId") REFERENCES "public"."WhatsAppConversation"("tenantId","id") ON DELETE SET NULL ("conversationId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenant_contact_fk" FOREIGN KEY ("tenantId","contactId") REFERENCES "public"."WhatsAppContact"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenant_template_fk" FOREIGN KEY ("tenantId","templateId") REFERENCES "public"."WhatsAppTemplate"("tenantId","id") ON DELETE SET NULL ("templateId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "WhatsAppConversation_tenant_actor_idx" ON "WhatsAppConversation" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "WhatsAppConversation_tenant_assignee_idx" ON "WhatsAppConversation" USING btree ("tenantId","assignedMemberId");--> statement-breakpoint
CREATE INDEX "WhatsAppConversation_tenant_department_idx" ON "WhatsAppConversation" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "WhatsAppConversation_tenant_shift_idx" ON "WhatsAppConversation" USING btree ("tenantId","shiftId");
