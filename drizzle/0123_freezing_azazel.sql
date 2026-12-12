CREATE TABLE "CouponRedemption" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"couponId" uuid NOT NULL,
	"tenantId" uuid NOT NULL,
	"userId" uuid NOT NULL,
	"paymentId" uuid NOT NULL,
	"status" text DEFAULT 'RESERVED' NOT NULL,
	"originalAmountMinor" integer NOT NULL,
	"discountMinor" integer NOT NULL,
	"finalAmountMinor" integer NOT NULL,
	"couponVersion" integer NOT NULL,
	"reservedUntil" timestamp (3) with time zone NOT NULL,
	"appliedAt" timestamp (3) with time zone,
	"releasedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "CouponRedemption_status_check" CHECK ("CouponRedemption"."status" IN ('RESERVED','APPLIED','RELEASED')),
	CONSTRAINT "CouponRedemption_amount_check" CHECK ("CouponRedemption"."discountMinor" >= 0 AND "CouponRedemption"."finalAmountMinor" >= 0 AND "CouponRedemption"."originalAmountMinor" = "CouponRedemption"."discountMinor" + "CouponRedemption"."finalAmountMinor")
);
--> statement-breakpoint
CREATE TABLE "Coupon" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"type" text NOT NULL,
	"percentOff" integer,
	"amountOffMinor" integer,
	"currency" text,
	"maxDiscountMinor" integer,
	"validFrom" timestamp (3) with time zone,
	"validUntil" timestamp (3) with time zone,
	"maxRedemptions" integer,
	"redeemedCount" integer DEFAULT 0 NOT NULL,
	"allowedPlanKeys" text[],
	"allowedIntervals" text[],
	"firstPurchaseOnly" boolean DEFAULT true NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"createdByStaffId" uuid NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp (3) with time zone,
	CONSTRAINT "Coupon_value_check" CHECK (("Coupon"."type" = 'PERCENT' AND "Coupon"."percentOff" BETWEEN 1 AND 100 AND "Coupon"."amountOffMinor" IS NULL) OR ("Coupon"."type" = 'FIXED_AMOUNT' AND "Coupon"."amountOffMinor" > 0 AND "Coupon"."percentOff" IS NULL AND "Coupon"."currency" IS NOT NULL)),
	CONSTRAINT "Coupon_dates_check" CHECK ("Coupon"."validUntil" IS NULL OR "Coupon"."validFrom" IS NULL OR "Coupon"."validUntil" > "Coupon"."validFrom"),
	CONSTRAINT "Coupon_limits_check" CHECK ("Coupon"."redeemedCount" >= 0 AND ("Coupon"."maxRedemptions" IS NULL OR "Coupon"."maxRedemptions" > 0) AND ("Coupon"."maxDiscountMinor" IS NULL OR "Coupon"."maxDiscountMinor" > 0)),
	CONSTRAINT "Coupon_code_check" CHECK ("Coupon"."code" ~ '^[A-Z0-9_-]{3,32}$')
);
--> statement-breakpoint
ALTER TABLE "SignupIntent" ADD COLUMN "couponCode" text;--> statement-breakpoint
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_couponId_Coupon_id_fk" FOREIGN KEY ("couponId") REFERENCES "public"."Coupon"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_paymentId_Payment_id_fk" FOREIGN KEY ("paymentId") REFERENCES "public"."Payment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "CouponRedemption_payment_unique" ON "CouponRedemption" USING btree ("paymentId");--> statement-breakpoint
CREATE UNIQUE INDEX "CouponRedemption_live_tenant_unique" ON "CouponRedemption" USING btree ("couponId","tenantId") WHERE "CouponRedemption"."status" IN ('RESERVED','APPLIED');--> statement-breakpoint
CREATE INDEX "CouponRedemption_expiry_idx" ON "CouponRedemption" USING btree ("status","reservedUntil");--> statement-breakpoint
CREATE INDEX "CouponRedemption_tenant_idx" ON "CouponRedemption" USING btree ("tenantId");--> statement-breakpoint
CREATE INDEX "CouponRedemption_user_idx" ON "CouponRedemption" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "Coupon_code_unique" ON "Coupon" USING btree ("code");--> statement-breakpoint
CREATE INDEX "Coupon_staff_idx" ON "Coupon" USING btree ("createdByStaffId");
--> statement-breakpoint
INSERT INTO "PlatformPermission" ("key","name","description","resource","action") VALUES
('coupons:read','View coupons','View discounts and usage','coupons','read'),
('coupons:create','Create coupons','Create discount codes','coupons','create'),
('coupons:update','Update coupons','Update discount codes','coupons','update'),
('coupons:delete','Delete coupons','Delete discount codes','coupons','delete') ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "PlatformRolePermission" ("roleId","permissionId") SELECT r.id,p.id FROM "PlatformRole" r CROSS JOIN "PlatformPermission" p WHERE r.key IN ('SUPER_ADMIN','BILLING_STAFF') AND p.resource='coupons' ON CONFLICT DO NOTHING;
