CREATE TABLE "TaskAttachment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"fileId" uuid,
	"uploadedByMemberId" uuid NOT NULL,
	"fileName" text NOT NULL,
	"mimeType" text NOT NULL,
	"fileSize" bigint NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "TaskChecklistItem" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"title" text NOT NULL,
	"isCompleted" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"completedByMemberId" uuid,
	"completedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "TaskChecklistItem_title_len_check" CHECK (char_length("TaskChecklistItem"."title") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "TaskLabelAssignment" (
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"labelId" uuid NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "TaskLabelAssignment_pkey" PRIMARY KEY("taskId","labelId")
);
--> statement-breakpoint
CREATE TABLE "TaskLabel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"createdByMemberId" uuid NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp (3) with time zone,
	CONSTRAINT "TaskLabel_name_len_check" CHECK (char_length("TaskLabel"."name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "TaskReminder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"recipientMemberId" uuid NOT NULL,
	"remindAt" timestamp (3) with time zone NOT NULL,
	"channel" text DEFAULT 'IN_APP' NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"dedupeKey" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sentAt" timestamp (3) with time zone,
	"cancelledAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "TaskReminder_status_check" CHECK ("TaskReminder"."status" IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'CANCELLED')),
	CONSTRAINT "TaskReminder_channel_check" CHECK ("TaskReminder"."channel" IN ('IN_APP', 'EMAIL'))
);
--> statement-breakpoint
CREATE TABLE "TaskWatcher" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"memberId" uuid NOT NULL,
	"addedByMemberId" uuid NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "Task" ADD COLUMN "parentTaskId" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "TaskLabel_tenantId_id_unique" ON "TaskLabel" USING btree ("tenantId","id");--> statement-breakpoint
ALTER TABLE "TaskAttachment" ADD CONSTRAINT "TaskAttachment_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskAttachment" ADD CONSTRAINT "TaskAttachment_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskAttachment" ADD CONSTRAINT "TaskAttachment_tenantId_uploadedByMemberId_fk" FOREIGN KEY ("tenantId","uploadedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskChecklistItem" ADD CONSTRAINT "TaskChecklistItem_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskChecklistItem" ADD CONSTRAINT "TaskChecklistItem_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskChecklistItem" ADD CONSTRAINT "TaskChecklistItem_tenantId_completedByMemberId_fk" FOREIGN KEY ("tenantId","completedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskLabelAssignment" ADD CONSTRAINT "TaskLabelAssignment_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskLabelAssignment" ADD CONSTRAINT "TaskLabelAssignment_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskLabelAssignment" ADD CONSTRAINT "TaskLabelAssignment_tenantId_labelId_fk" FOREIGN KEY ("tenantId","labelId") REFERENCES "public"."TaskLabel"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskLabel" ADD CONSTRAINT "TaskLabel_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskLabel" ADD CONSTRAINT "TaskLabel_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskReminder" ADD CONSTRAINT "TaskReminder_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskReminder" ADD CONSTRAINT "TaskReminder_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskReminder" ADD CONSTRAINT "TaskReminder_tenantId_recipientMemberId_fk" FOREIGN KEY ("tenantId","recipientMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskWatcher" ADD CONSTRAINT "TaskWatcher_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskWatcher" ADD CONSTRAINT "TaskWatcher_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskWatcher" ADD CONSTRAINT "TaskWatcher_tenantId_memberId_fk" FOREIGN KEY ("tenantId","memberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskWatcher" ADD CONSTRAINT "TaskWatcher_tenantId_addedByMemberId_fk" FOREIGN KEY ("tenantId","addedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "TaskAttachment_tenantId_taskId_idx" ON "TaskAttachment" USING btree ("tenantId","taskId") WHERE "TaskAttachment"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "TaskChecklistItem_tenantId_taskId_pos_idx" ON "TaskChecklistItem" USING btree ("tenantId","taskId","position");--> statement-breakpoint
CREATE INDEX "TaskLabelAssignment_tenantId_labelId_idx" ON "TaskLabelAssignment" USING btree ("tenantId","labelId");--> statement-breakpoint
CREATE UNIQUE INDEX "TaskLabel_tenantId_name_active_unique" ON "TaskLabel" USING btree ("tenantId",lower("name")) WHERE "TaskLabel"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "TaskReminder_pending_remindAt_idx" ON "TaskReminder" USING btree ("remindAt") WHERE "TaskReminder"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "TaskReminder_tenantId_taskId_idx" ON "TaskReminder" USING btree ("tenantId","taskId");--> statement-breakpoint
CREATE UNIQUE INDEX "TaskReminder_dedupeKey_unique" ON "TaskReminder" USING btree ("dedupeKey");--> statement-breakpoint
CREATE UNIQUE INDEX "TaskWatcher_tenant_task_member_unique" ON "TaskWatcher" USING btree ("tenantId","taskId","memberId");--> statement-breakpoint
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_parentTaskId_fk" FOREIGN KEY ("tenantId","parentTaskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE set null ON UPDATE no action;