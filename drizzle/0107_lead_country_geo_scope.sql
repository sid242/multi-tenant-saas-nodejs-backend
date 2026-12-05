ALTER TABLE "Lead" ADD COLUMN "countryGeoId" bigint;--> statement-breakpoint
CREATE INDEX "Lead_tenantId_countryGeoId_idx" ON "Lead" USING btree ("tenantId","countryGeoId");