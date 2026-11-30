CREATE TABLE "TenantSsoDomain" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"domain" text NOT NULL,
	"verificationToken" text NOT NULL,
	"verifiedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "UserSsoIdentity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid NOT NULL,
	"tenantId" uuid NOT NULL,
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ADD COLUMN "trust_unverified_email" boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE "TenantSsoDomain" ADD CONSTRAINT "TenantSsoDomain_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "UserSsoIdentity" ADD CONSTRAINT "UserSsoIdentity_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "UserSsoIdentity" ADD CONSTRAINT "UserSsoIdentity_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "TenantSsoDomain_tenantId_domain_unique" ON "TenantSsoDomain" USING btree ("tenantId","domain");--> statement-breakpoint
CREATE UNIQUE INDEX "TenantSsoDomain_domain_verified_unique" ON "TenantSsoDomain" USING btree ("domain") WHERE "TenantSsoDomain"."verifiedAt" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "UserSsoIdentity_tenantId_issuer_subject_unique" ON "UserSsoIdentity" USING btree ("tenantId","issuer","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "UserSsoIdentity_tenantId_userId_issuer_unique" ON "UserSsoIdentity" USING btree ("tenantId","userId","issuer");--> statement-breakpoint
CREATE INDEX "UserSsoIdentity_userId_idx" ON "UserSsoIdentity" USING btree ("userId");