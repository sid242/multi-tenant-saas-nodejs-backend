CREATE TABLE "SupportAccessApproval" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"requestedByStaffId" uuid NOT NULL,
	"kind" text NOT NULL,
	"scope" "SupportSessionScope" NOT NULL,
	"mode" "SupportSessionMode" NOT NULL,
	"targetMemberId" uuid,
	"durationMinutes" integer NOT NULL,
	"reason" text NOT NULL,
	"approvedByStaffId" uuid,
	"approvedByMemberId" uuid,
	"approvedAt" timestamp with time zone,
	"expiresAt" timestamp with time zone NOT NULL,
	"consumedAt" timestamp with time zone,
	"requestId" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_requestedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("requestedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_approvedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("approvedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "SupportAccessApproval_tenantId_expiresAt_idx" ON "SupportAccessApproval" USING btree ("tenantId","expiresAt");--> statement-breakpoint
CREATE INDEX "SupportAccessApproval_requester_createdAt_idx" ON "SupportAccessApproval" USING btree ("requestedByStaffId","createdAt");