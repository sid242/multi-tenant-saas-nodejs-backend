CREATE TABLE "PlatformTaskActivity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"taskId" uuid NOT NULL,
	"actorType" text DEFAULT 'STAFF' NOT NULL,
	"actorStaffId" uuid,
	"eventType" text NOT NULL,
	"oldValue" jsonb,
	"newValue" jsonb,
	"requestId" text,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "PlatformTaskActivity_actorType_check" CHECK ("PlatformTaskActivity"."actorType" IN ('USER', 'STAFF', 'SYSTEM'))
);
--> statement-breakpoint
CREATE TABLE "PlatformTaskAssignee" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"taskId" uuid NOT NULL,
	"staffId" uuid NOT NULL,
	"role" text DEFAULT 'PRIMARY' NOT NULL,
	"assignedByStaffId" uuid NOT NULL,
	"assignedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"removedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "PlatformTaskAssignee_role_check" CHECK ("PlatformTaskAssignee"."role" IN ('PRIMARY', 'COLLABORATOR'))
);
--> statement-breakpoint
CREATE TABLE "PlatformTaskComment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"taskId" uuid NOT NULL,
	"authorStaffId" uuid NOT NULL,
	"body" text NOT NULL,
	"editedAt" timestamp (3) with time zone,
	"deletedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlatformTask" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'TODO' NOT NULL,
	"priority" text DEFAULT 'MEDIUM' NOT NULL,
	"visibility" text DEFAULT 'PLATFORM' NOT NULL,
	"isAllDay" boolean DEFAULT true NOT NULL,
	"startDate" date,
	"dueDate" date,
	"startsAt" timestamp (3) with time zone,
	"endsAt" timestamp (3) with time zone,
	"timezone" text,
	"estimatedMinutes" integer,
	"createdByStaffId" uuid NOT NULL,
	"updatedByStaffId" uuid NOT NULL,
	"completedByStaffId" uuid,
	"completedAt" timestamp (3) with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp (3) with time zone,
	CONSTRAINT "PlatformTask_title_len_check" CHECK (char_length("PlatformTask"."title") BETWEEN 1 AND 200),
	CONSTRAINT "PlatformTask_status_check" CHECK ("PlatformTask"."status" IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED')),
	CONSTRAINT "PlatformTask_priority_check" CHECK ("PlatformTask"."priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
	CONSTRAINT "PlatformTask_visibility_check" CHECK ("PlatformTask"."visibility" IN ('PERSONAL', 'PLATFORM')),
	CONSTRAINT "PlatformTask_schedule_mode_check" CHECK ((
        ("PlatformTask"."isAllDay" = true AND "PlatformTask"."startsAt" IS NULL AND "PlatformTask"."endsAt" IS NULL)
        OR
        ("PlatformTask"."isAllDay" = false AND "PlatformTask"."startsAt" IS NOT NULL AND "PlatformTask"."timezone" IS NOT NULL AND "PlatformTask"."startDate" IS NULL AND "PlatformTask"."dueDate" IS NULL)
      )),
	CONSTRAINT "PlatformTask_date_order_check" CHECK (("PlatformTask"."startDate" IS NULL OR "PlatformTask"."dueDate" IS NULL OR "PlatformTask"."dueDate" >= "PlatformTask"."startDate")),
	CONSTRAINT "PlatformTask_ts_order_check" CHECK (("PlatformTask"."startsAt" IS NULL OR "PlatformTask"."endsAt" IS NULL OR "PlatformTask"."endsAt" >= "PlatformTask"."startsAt"))
);
--> statement-breakpoint
CREATE TABLE "TaskActivity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"actorType" text DEFAULT 'USER' NOT NULL,
	"actorMemberId" uuid,
	"impersonatorUserId" uuid,
	"eventType" text NOT NULL,
	"oldValue" jsonb,
	"newValue" jsonb,
	"requestId" text,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "TaskActivity_actorType_check" CHECK ("TaskActivity"."actorType" IN ('USER', 'STAFF', 'SYSTEM'))
);
--> statement-breakpoint
CREATE TABLE "TaskAssignee" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"memberId" uuid NOT NULL,
	"role" text DEFAULT 'PRIMARY' NOT NULL,
	"assignedByMemberId" uuid NOT NULL,
	"assignedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"removedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "TaskAssignee_role_check" CHECK ("TaskAssignee"."role" IN ('PRIMARY', 'COLLABORATOR'))
);
--> statement-breakpoint
CREATE TABLE "TaskComment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"taskId" uuid NOT NULL,
	"authorMemberId" uuid NOT NULL,
	"body" text NOT NULL,
	"editedAt" timestamp (3) with time zone,
	"deletedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'TODO' NOT NULL,
	"priority" text DEFAULT 'MEDIUM' NOT NULL,
	"visibility" text DEFAULT 'WORKSPACE' NOT NULL,
	"departmentId" uuid,
	"isAllDay" boolean DEFAULT true NOT NULL,
	"startDate" date,
	"dueDate" date,
	"startsAt" timestamp (3) with time zone,
	"endsAt" timestamp (3) with time zone,
	"timezone" text,
	"estimatedMinutes" integer,
	"createdByMemberId" uuid NOT NULL,
	"updatedByMemberId" uuid NOT NULL,
	"completedByMemberId" uuid,
	"completedAt" timestamp (3) with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp (3) with time zone,
	CONSTRAINT "Task_title_len_check" CHECK (char_length("Task"."title") BETWEEN 1 AND 200),
	CONSTRAINT "Task_status_check" CHECK ("Task"."status" IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED')),
	CONSTRAINT "Task_priority_check" CHECK ("Task"."priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
	CONSTRAINT "Task_visibility_check" CHECK ("Task"."visibility" IN ('PERSONAL', 'DEPARTMENT', 'WORKSPACE')),
	CONSTRAINT "Task_schedule_mode_check" CHECK ((
        ("Task"."isAllDay" = true AND "Task"."startsAt" IS NULL AND "Task"."endsAt" IS NULL)
        OR
        ("Task"."isAllDay" = false AND "Task"."startsAt" IS NOT NULL AND "Task"."timezone" IS NOT NULL AND "Task"."startDate" IS NULL AND "Task"."dueDate" IS NULL)
      )),
	CONSTRAINT "Task_date_order_check" CHECK (("Task"."startDate" IS NULL OR "Task"."dueDate" IS NULL OR "Task"."dueDate" >= "Task"."startDate")),
	CONSTRAINT "Task_ts_order_check" CHECK (("Task"."startsAt" IS NULL OR "Task"."endsAt" IS NULL OR "Task"."endsAt" >= "Task"."startsAt"))
);
--> statement-breakpoint
ALTER TABLE "PlatformTaskActivity" ADD CONSTRAINT "PlatformTaskActivity_taskId_PlatformTask_id_fk" FOREIGN KEY ("taskId") REFERENCES "public"."PlatformTask"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTaskActivity" ADD CONSTRAINT "PlatformTaskActivity_actorStaffId_PlatformStaff_id_fk" FOREIGN KEY ("actorStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTaskAssignee" ADD CONSTRAINT "PlatformTaskAssignee_taskId_PlatformTask_id_fk" FOREIGN KEY ("taskId") REFERENCES "public"."PlatformTask"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTaskAssignee" ADD CONSTRAINT "PlatformTaskAssignee_staffId_PlatformStaff_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "Task_tenantId_id_unique" ON "Task" USING btree ("tenantId","id");--> statement-breakpoint
ALTER TABLE "PlatformTaskAssignee" ADD CONSTRAINT "PlatformTaskAssignee_assignedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("assignedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTaskComment" ADD CONSTRAINT "PlatformTaskComment_taskId_PlatformTask_id_fk" FOREIGN KEY ("taskId") REFERENCES "public"."PlatformTask"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTaskComment" ADD CONSTRAINT "PlatformTaskComment_authorStaffId_PlatformStaff_id_fk" FOREIGN KEY ("authorStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTask" ADD CONSTRAINT "PlatformTask_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTask" ADD CONSTRAINT "PlatformTask_updatedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("updatedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "PlatformTask" ADD CONSTRAINT "PlatformTask_completedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("completedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_tenantId_actorMemberId_fk" FOREIGN KEY ("tenantId","actorMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssignee_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssignee_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssignee_tenantId_memberId_fk" FOREIGN KEY ("tenantId","memberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssignee_tenantId_assignedByMemberId_fk" FOREIGN KEY ("tenantId","assignedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_tenantId_taskId_fk" FOREIGN KEY ("tenantId","taskId") REFERENCES "public"."Task"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_tenantId_authorMemberId_fk" FOREIGN KEY ("tenantId","authorMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_departmentId_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_updatedByMemberId_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_completedByMemberId_fk" FOREIGN KEY ("tenantId","completedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "PlatformTaskActivity_taskId_createdAt_idx" ON "PlatformTaskActivity" USING btree ("taskId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformTaskAssignee_active_task_staff_unique" ON "PlatformTaskAssignee" USING btree ("taskId","staffId") WHERE "PlatformTaskAssignee"."removedAt" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "PlatformTaskAssignee_active_primary_unique" ON "PlatformTaskAssignee" USING btree ("taskId") WHERE "PlatformTaskAssignee"."role" = 'PRIMARY' AND "PlatformTaskAssignee"."removedAt" IS NULL;--> statement-breakpoint
CREATE INDEX "PlatformTaskAssignee_staffId_active_idx" ON "PlatformTaskAssignee" USING btree ("staffId") WHERE "PlatformTaskAssignee"."removedAt" is null;--> statement-breakpoint
CREATE INDEX "PlatformTaskComment_taskId_createdAt_idx" ON "PlatformTaskComment" USING btree ("taskId","createdAt");--> statement-breakpoint
CREATE INDEX "PlatformTask_status_dueDate_idx" ON "PlatformTask" USING btree ("status","dueDate") WHERE "PlatformTask"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "PlatformTask_dueDate_idx" ON "PlatformTask" USING btree ("dueDate") WHERE "PlatformTask"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "PlatformTask_startsAt_idx" ON "PlatformTask" USING btree ("startsAt") WHERE "PlatformTask"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "PlatformTask_createdByStaffId_idx" ON "PlatformTask" USING btree ("createdByStaffId");--> statement-breakpoint
CREATE INDEX "TaskActivity_tenantId_taskId_createdAt_idx" ON "TaskActivity" USING btree ("tenantId","taskId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "TaskAssignee_active_task_member_unique" ON "TaskAssignee" USING btree ("tenantId","taskId","memberId") WHERE "TaskAssignee"."removedAt" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "TaskAssignee_active_primary_unique" ON "TaskAssignee" USING btree ("tenantId","taskId") WHERE "TaskAssignee"."role" = 'PRIMARY' AND "TaskAssignee"."removedAt" IS NULL;--> statement-breakpoint
CREATE INDEX "TaskAssignee_tenantId_memberId_active_idx" ON "TaskAssignee" USING btree ("tenantId","memberId") WHERE "TaskAssignee"."removedAt" is null;--> statement-breakpoint
CREATE INDEX "TaskComment_tenantId_taskId_createdAt_idx" ON "TaskComment" USING btree ("tenantId","taskId","createdAt");--> statement-breakpoint
CREATE INDEX "Task_tenantId_status_dueDate_idx" ON "Task" USING btree ("tenantId","status","dueDate") WHERE "Task"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "Task_tenantId_dueDate_idx" ON "Task" USING btree ("tenantId","dueDate") WHERE "Task"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "Task_tenantId_startsAt_idx" ON "Task" USING btree ("tenantId","startsAt") WHERE "Task"."deletedAt" is null;--> statement-breakpoint
CREATE INDEX "Task_tenantId_createdByMemberId_idx" ON "Task" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "Task_tenantId_departmentId_idx" ON "Task" USING btree ("tenantId","departmentId");