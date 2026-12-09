ALTER TABLE "Plan" ADD COLUMN "razorpayPlanIds" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "Subscription" ADD COLUMN "mode" text DEFAULT 'test' NOT NULL;--> statement-breakpoint
ALTER TABLE "Payment" ADD COLUMN "mode" text DEFAULT 'test' NOT NULL;--> statement-breakpoint
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_mode_check" CHECK ("Subscription"."mode" IN ('test', 'live'));--> statement-breakpoint
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_mode_check" CHECK ("Payment"."mode" IN ('test', 'live'));