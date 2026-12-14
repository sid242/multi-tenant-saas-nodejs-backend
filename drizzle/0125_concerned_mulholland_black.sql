CREATE TABLE "PlatformEmailMessage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"templateId" uuid,
	"toEmail" text NOT NULL,
	"fromEmail" text,
	"subject" text NOT NULL,
	"status" "EmailDeliveryStatus" DEFAULT 'QUEUED' NOT NULL,
	"providerMessageId" text,
	"errorMessage" text,
	"sentById" uuid,
	"sentAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformEmailTemplateVersion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"templateId" uuid NOT NULL,
	"versionNumber" integer NOT NULL,
	"subject" text NOT NULL,
	"htmlContent" text NOT NULL,
	"designJson" jsonb,
	"variables" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"changelog" text,
	"createdById" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformEmailTemplate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"subject" text NOT NULL,
	"category" "EmailTemplateCategory" DEFAULT 'CUSTOM' NOT NULL,
	"status" "EmailTemplateStatus" DEFAULT 'DRAFT' NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"currentVersion" integer DEFAULT 1 NOT NULL,
	"lastPublishedAt" timestamp (3) with time zone,
	"description" text,
	"senderName" text,
	"fromEmail" text,
	"replyTo" text,
	"htmlContent" text NOT NULL,
	"designJson" jsonb,
	"variables" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"createdById" uuid,
	"updatedById" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformWhatsAppAccount" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wabaId" text NOT NULL,
	"businessId" text,
	"displayName" text NOT NULL,
	"encryptedAccessToken" text NOT NULL,
	"tokenKeyVersion" text DEFAULT 'default' NOT NULL,
	"tokenExpiresAt" timestamp (3) with time zone,
	"connectionStatus" "WhatsAppAccountStatus" DEFAULT 'NOT_CONNECTED' NOT NULL,
	"connectedById" uuid,
	"connectedAt" timestamp (3) with time zone,
	"disconnectedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformWhatsAppMessage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"businessAccountId" uuid NOT NULL,
	"phoneNumberId" uuid,
	"templateId" uuid,
	"toPhone" text NOT NULL,
	"messageType" "WhatsAppMessageType" DEFAULT 'TEMPLATE' NOT NULL,
	"bodyPreview" text,
	"metaMessageId" text,
	"status" "WhatsAppMessageInternalStatus" DEFAULT 'QUEUED' NOT NULL,
	"errorMessage" text,
	"sentById" uuid,
	"sentAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformWhatsAppPhoneNumber" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"businessAccountId" uuid NOT NULL,
	"metaPhoneNumberId" text NOT NULL,
	"displayPhoneNumber" text NOT NULL,
	"verifiedName" text,
	"qualityRating" text,
	"messagingLimitTier" text,
	"isDefault" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'CONNECTED' NOT NULL,
	"lastSyncedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformWhatsAppTemplate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"businessAccountId" uuid NOT NULL,
	"metaTemplateId" text,
	"name" text NOT NULL,
	"category" "WhatsAppTemplateCategory" NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"components" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "WhatsAppTemplateStatus" DEFAULT 'DRAFT' NOT NULL,
	"rejectionReason" text,
	"qualityRating" text,
	"submittedAt" timestamp (3) with time zone,
	"approvedAt" timestamp (3) with time zone,
	"lastSyncedAt" timestamp (3) with time zone,
	"createdById" uuid,
	"updatedById" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "PlatformEmailMessage" ADD CONSTRAINT "PlatformEmailMessage_templateId_PlatformEmailTemplate_id_fk" FOREIGN KEY ("templateId") REFERENCES "public"."PlatformEmailTemplate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformEmailMessage" ADD CONSTRAINT "PlatformEmailMessage_sentById_PlatformStaff_id_fk" FOREIGN KEY ("sentById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformEmailTemplateVersion" ADD CONSTRAINT "PlatformEmailTemplateVersion_templateId_PlatformEmailTemplate_id_fk" FOREIGN KEY ("templateId") REFERENCES "public"."PlatformEmailTemplate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformEmailTemplateVersion" ADD CONSTRAINT "PlatformEmailTemplateVersion_createdById_PlatformStaff_id_fk" FOREIGN KEY ("createdById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformEmailTemplate" ADD CONSTRAINT "PlatformEmailTemplate_createdById_PlatformStaff_id_fk" FOREIGN KEY ("createdById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformEmailTemplate" ADD CONSTRAINT "PlatformEmailTemplate_updatedById_PlatformStaff_id_fk" FOREIGN KEY ("updatedById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppAccount" ADD CONSTRAINT "PlatformWhatsAppAccount_connectedById_PlatformStaff_id_fk" FOREIGN KEY ("connectedById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppMessage" ADD CONSTRAINT "PlatformWhatsAppMessage_businessAccountId_PlatformWhatsAppAccount_id_fk" FOREIGN KEY ("businessAccountId") REFERENCES "public"."PlatformWhatsAppAccount"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppMessage" ADD CONSTRAINT "PlatformWhatsAppMessage_phoneNumberId_PlatformWhatsAppPhoneNumber_id_fk" FOREIGN KEY ("phoneNumberId") REFERENCES "public"."PlatformWhatsAppPhoneNumber"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppMessage" ADD CONSTRAINT "PlatformWhatsAppMessage_templateId_PlatformWhatsAppTemplate_id_fk" FOREIGN KEY ("templateId") REFERENCES "public"."PlatformWhatsAppTemplate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppMessage" ADD CONSTRAINT "PlatformWhatsAppMessage_sentById_PlatformStaff_id_fk" FOREIGN KEY ("sentById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppPhoneNumber" ADD CONSTRAINT "PlatformWhatsAppPhoneNumber_businessAccountId_PlatformWhatsAppAccount_id_fk" FOREIGN KEY ("businessAccountId") REFERENCES "public"."PlatformWhatsAppAccount"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppTemplate" ADD CONSTRAINT "PlatformWhatsAppTemplate_businessAccountId_PlatformWhatsAppAccount_id_fk" FOREIGN KEY ("businessAccountId") REFERENCES "public"."PlatformWhatsAppAccount"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppTemplate" ADD CONSTRAINT "PlatformWhatsAppTemplate_createdById_PlatformStaff_id_fk" FOREIGN KEY ("createdById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppTemplate" ADD CONSTRAINT "PlatformWhatsAppTemplate_updatedById_PlatformStaff_id_fk" FOREIGN KEY ("updatedById") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "PlatformEmailMessage_templateId_idx" ON "PlatformEmailMessage" USING btree ("templateId");--> statement-breakpoint
CREATE INDEX "PlatformEmailMessage_status_idx" ON "PlatformEmailMessage" USING btree ("status");--> statement-breakpoint
CREATE INDEX "PlatformEmailMessage_createdAt_idx" ON "PlatformEmailMessage" USING btree ("createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformEmailTemplateVersion_template_version_unique" ON "PlatformEmailTemplateVersion" USING btree ("templateId","versionNumber");--> statement-breakpoint
CREATE INDEX "PlatformEmailTemplateVersion_templateId_idx" ON "PlatformEmailTemplateVersion" USING btree ("templateId");--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformEmailTemplate_slug_locale_unique" ON "PlatformEmailTemplate" USING btree ("slug","locale");--> statement-breakpoint
CREATE INDEX "PlatformEmailTemplate_status_idx" ON "PlatformEmailTemplate" USING btree ("status");--> statement-breakpoint
CREATE INDEX "PlatformEmailTemplate_category_idx" ON "PlatformEmailTemplate" USING btree ("category");--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformWhatsAppAccount_wabaId_unique" ON "PlatformWhatsAppAccount" USING btree ("wabaId");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppAccount_status_idx" ON "PlatformWhatsAppAccount" USING btree ("connectionStatus");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppMessage_accountId_idx" ON "PlatformWhatsAppMessage" USING btree ("businessAccountId");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppMessage_status_idx" ON "PlatformWhatsAppMessage" USING btree ("status");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppMessage_createdAt_idx" ON "PlatformWhatsAppMessage" USING btree ("createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformWhatsAppPhoneNumber_metaId_unique" ON "PlatformWhatsAppPhoneNumber" USING btree ("metaPhoneNumberId");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppPhoneNumber_accountId_idx" ON "PlatformWhatsAppPhoneNumber" USING btree ("businessAccountId");--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformWhatsAppTemplate_account_name_lang_unique" ON "PlatformWhatsAppTemplate" USING btree ("businessAccountId","name","language");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppTemplate_accountId_idx" ON "PlatformWhatsAppTemplate" USING btree ("businessAccountId");--> statement-breakpoint
CREATE INDEX "PlatformWhatsAppTemplate_status_idx" ON "PlatformWhatsAppTemplate" USING btree ("status");