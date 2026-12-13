CREATE TABLE "NotificationDelivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notificationId" uuid NOT NULL,
	"tenantId" uuid,
	"recipientUserId" uuid NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"nextAttemptAt" timestamp (3) with time zone,
	"claimToken" text,
	"leaseExpiresAt" timestamp (3) with time zone,
	"lastError" text,
	"providerReference" text,
	"dispatchedAt" timestamp (3) with time zone,
	"deliveredAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "NotificationDelivery_channel_check" CHECK ("NotificationDelivery"."channel" IN ('EMAIL', 'PUSH')),
	CONSTRAINT "NotificationDelivery_status_check" CHECK ("NotificationDelivery"."status" IN ('PENDING', 'QUEUED', 'PROCESSING', 'ACCEPTED', 'DELIVERED', 'FAILED', 'SKIPPED', 'UNKNOWN'))
);
--> statement-breakpoint
ALTER TABLE "OutboxEvent" ADD COLUMN "claimToken" text;--> statement-breakpoint
ALTER TABLE "OutboxEvent" ADD COLUMN "leaseExpiresAt" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "OutboxEvent" ADD COLUMN "nextAttemptAt" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "TaskReminder" ADD COLUMN "claimToken" text;--> statement-breakpoint
ALTER TABLE "TaskReminder" ADD COLUMN "leaseExpiresAt" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "TaskReminder" ADD COLUMN "nextAttemptAt" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_Notification_id_fk" FOREIGN KEY ("notificationId") REFERENCES "public"."Notification"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_recipientUserId_User_id_fk" FOREIGN KEY ("recipientUserId") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "NotificationDelivery_notificationId_channel_unique" ON "NotificationDelivery" USING btree ("notificationId","channel");--> statement-breakpoint
CREATE INDEX "NotificationDelivery_tenantId_recipientUserId_idx" ON "NotificationDelivery" USING btree ("tenantId","recipientUserId");--> statement-breakpoint
CREATE INDEX "NotificationDelivery_status_nextAttemptAt_idx" ON "NotificationDelivery" USING btree ("status","nextAttemptAt");--> statement-breakpoint
CREATE INDEX "NotificationDelivery_processing_leaseExpiresAt_idx" ON "NotificationDelivery" USING btree ("leaseExpiresAt") WHERE "NotificationDelivery"."status" = 'PROCESSING';--> statement-breakpoint
CREATE INDEX "OutboxEvent_pending_nextAttemptAt_idx" ON "OutboxEvent" USING btree ("nextAttemptAt") WHERE "OutboxEvent"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "OutboxEvent_processing_leaseExpiresAt_idx" ON "OutboxEvent" USING btree ("leaseExpiresAt") WHERE "OutboxEvent"."status" = 'PROCESSING';--> statement-breakpoint
CREATE INDEX "TaskReminder_processing_leaseExpiresAt_idx" ON "TaskReminder" USING btree ("leaseExpiresAt") WHERE "TaskReminder"."status" = 'PROCESSING';