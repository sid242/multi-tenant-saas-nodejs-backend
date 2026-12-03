CREATE TYPE "public"."MemberScopeDimension" AS ENUM('DEPARTMENT', 'SHIFT', 'GEO');--> statement-breakpoint
CREATE TABLE "Department" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"parentId" uuid,
	"name" text NOT NULL,
	"code" text,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "Shift" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"name" text NOT NULL,
	"startTime" text NOT NULL,
	"endTime" text NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "EntityAssignment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"entityType" text NOT NULL,
	"entityId" uuid NOT NULL,
	"assigneeMemberId" uuid NOT NULL,
	"assignedByMemberId" uuid,
	"assignedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"unassignedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "MemberDataScope" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" uuid NOT NULL,
	"memberId" uuid NOT NULL,
	"dimension" "MemberScopeDimension" NOT NULL,
	"departmentId" uuid,
	"shiftId" uuid,
	"geoLevel" smallint,
	"geoEntityId" bigint,
	"includeChildren" boolean DEFAULT true NOT NULL,
	"grantedByMemberId" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "MemberDataScope_dimension_columns_check" CHECK ((
        ("MemberDataScope"."dimension" = 'DEPARTMENT' AND "MemberDataScope"."departmentId" IS NOT NULL AND "MemberDataScope"."shiftId" IS NULL AND "MemberDataScope"."geoLevel" IS NULL AND "MemberDataScope"."geoEntityId" IS NULL)
        OR ("MemberDataScope"."dimension" = 'SHIFT' AND "MemberDataScope"."shiftId" IS NOT NULL AND "MemberDataScope"."departmentId" IS NULL AND "MemberDataScope"."geoLevel" IS NULL AND "MemberDataScope"."geoEntityId" IS NULL)
        OR ("MemberDataScope"."dimension" = 'GEO' AND "MemberDataScope"."geoLevel" IS NOT NULL AND "MemberDataScope"."geoEntityId" IS NOT NULL AND "MemberDataScope"."departmentId" IS NULL AND "MemberDataScope"."shiftId" IS NULL)
      ))
);
--> statement-breakpoint
CREATE TABLE "MemberHierarchy" (
	"tenantId" uuid NOT NULL,
	"ancestorId" uuid NOT NULL,
	"descendantId" uuid NOT NULL,
	"depth" integer NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "MemberHierarchy_ancestorId_descendantId_pk" PRIMARY KEY("ancestorId","descendantId"),
	CONSTRAINT "MemberHierarchy_depth_nonnegative_check" CHECK ("MemberHierarchy"."depth" >= 0)
);
--> statement-breakpoint
CREATE TABLE "TenantGeoAccess" (
	"tenantId" uuid NOT NULL,
	"geoLevel" smallint NOT NULL,
	"geoEntityId" bigint NOT NULL,
	"includeChildren" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "TenantGeoAccess_tenantId_geoLevel_geoEntityId_pk" PRIMARY KEY("tenantId","geoLevel","geoEntityId")
);
--> statement-breakpoint
ALTER TABLE "TenantMember" ADD COLUMN "primaryDepartmentId" uuid;--> statement-breakpoint
ALTER TABLE "TenantMember" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "Department_tenantId_id_unique" ON "Department" USING btree ("tenantId","id");--> statement-breakpoint
CREATE UNIQUE INDEX "Shift_tenantId_id_unique" ON "Shift" USING btree ("tenantId","id");--> statement-breakpoint
ALTER TABLE "Department" ADD CONSTRAINT "Department_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Department" ADD CONSTRAINT "Department_tenantId_parentId_fk" FOREIGN KEY ("tenantId","parentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE SET NULL ("parentId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EntityAssignment" ADD CONSTRAINT "EntityAssignment_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EntityAssignment" ADD CONSTRAINT "EntityAssignment_tenantId_assigneeMemberId_fk" FOREIGN KEY ("tenantId","assigneeMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EntityAssignment" ADD CONSTRAINT "EntityAssignment_tenantId_assignedByMemberId_fk" FOREIGN KEY ("tenantId","assignedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("assignedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberDataScope" ADD CONSTRAINT "MemberDataScope_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberDataScope" ADD CONSTRAINT "MemberDataScope_tenantId_memberId_fk" FOREIGN KEY ("tenantId","memberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberDataScope" ADD CONSTRAINT "MemberDataScope_tenantId_departmentId_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberDataScope" ADD CONSTRAINT "MemberDataScope_tenantId_shiftId_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberDataScope" ADD CONSTRAINT "MemberDataScope_tenantId_grantedByMemberId_fk" FOREIGN KEY ("tenantId","grantedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("grantedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberHierarchy" ADD CONSTRAINT "MemberHierarchy_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberHierarchy" ADD CONSTRAINT "MemberHierarchy_tenantId_ancestorId_fk" FOREIGN KEY ("tenantId","ancestorId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MemberHierarchy" ADD CONSTRAINT "MemberHierarchy_tenantId_descendantId_fk" FOREIGN KEY ("tenantId","descendantId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantGeoAccess" ADD CONSTRAINT "TenantGeoAccess_tenantId_Tenant_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."Tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "Department_tenantId_name_active_unique" ON "Department" USING btree ("tenantId",lower("name")) WHERE "Department"."deletedAt" IS NULL;--> statement-breakpoint
CREATE INDEX "Department_tenantId_parentId_idx" ON "Department" USING btree ("tenantId","parentId");--> statement-breakpoint
CREATE UNIQUE INDEX "Shift_tenantId_name_unique" ON "Shift" USING btree ("tenantId",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "EntityAssignment_active_unique" ON "EntityAssignment" USING btree ("tenantId","entityType","entityId","assigneeMemberId") WHERE "EntityAssignment"."unassignedAt" IS NULL;--> statement-breakpoint
CREATE INDEX "EntityAssignment_tenantId_assignee_entityType_idx" ON "EntityAssignment" USING btree ("tenantId","assigneeMemberId","entityType");--> statement-breakpoint
CREATE INDEX "EntityAssignment_tenantId_entityType_entityId_idx" ON "EntityAssignment" USING btree ("tenantId","entityType","entityId");--> statement-breakpoint
CREATE INDEX "MemberDataScope_tenantId_memberId_dimension_idx" ON "MemberDataScope" USING btree ("tenantId","memberId","dimension");--> statement-breakpoint
CREATE UNIQUE INDEX "MemberDataScope_member_dept_unique" ON "MemberDataScope" USING btree ("tenantId","memberId","departmentId") WHERE "MemberDataScope"."dimension" = 'DEPARTMENT';--> statement-breakpoint
CREATE UNIQUE INDEX "MemberDataScope_member_shift_unique" ON "MemberDataScope" USING btree ("tenantId","memberId","shiftId") WHERE "MemberDataScope"."dimension" = 'SHIFT';--> statement-breakpoint
CREATE UNIQUE INDEX "MemberDataScope_member_geo_unique" ON "MemberDataScope" USING btree ("tenantId","memberId","geoLevel","geoEntityId") WHERE "MemberDataScope"."dimension" = 'GEO';--> statement-breakpoint
CREATE INDEX "MemberHierarchy_tenantId_descendantId_idx" ON "MemberHierarchy" USING btree ("tenantId","descendantId");--> statement-breakpoint
CREATE INDEX "MemberHierarchy_tenantId_ancestorId_depth_idx" ON "MemberHierarchy" USING btree ("tenantId","ancestorId","depth");--> statement-breakpoint
ALTER TABLE "TenantMember" ADD CONSTRAINT "TenantMember_tenantId_primaryDepartmentId_fk" FOREIGN KEY ("tenantId","primaryDepartmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE SET NULL ("primaryDepartmentId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantMember" ADD CONSTRAINT "TenantMember_tenantId_shiftId_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE SET NULL ("shiftId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantMember" ADD CONSTRAINT "TenantMember_tenantId_managerMemberId_fk" FOREIGN KEY ("tenantId","managerMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("managerMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantMember" ADD CONSTRAINT "TenantMember_tenantId_offboardedByMemberId_fk" FOREIGN KEY ("tenantId","offboardedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("offboardedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantMember" ADD CONSTRAINT "TenantMember_tenantId_reassignedToMemberId_fk" FOREIGN KEY ("tenantId","reassignedToMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("reassignedToMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "TenantMember_primaryDepartmentId_idx" ON "TenantMember" USING btree ("tenantId","primaryDepartmentId");--> statement-breakpoint
CREATE INDEX "TenantMember_shiftId_idx" ON "TenantMember" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "TenantMember_managerMemberId_idx" ON "TenantMember" USING btree ("tenantId","managerMemberId");--> statement-breakpoint
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'Department',
    'Shift',
    'EntityAssignment',
    'MemberDataScope',
    'MemberHierarchy',
    'TenantGeoAccess'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation_policy" ON %I', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "platform_bypass_policy" ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation_policy" ON %I FOR ALL TO tenant_app_role, app_runtime, public USING (("tenantId" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)) WITH CHECK (("tenantId" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid))',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY "platform_bypass_policy" ON %I FOR ALL TO app_platform_role USING (true) WITH CHECK (true)',
      tbl
    );
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO tenant_app_role, app_runtime, app_platform_role',
      tbl
    );
  END LOOP;
END $$;--> statement-breakpoint
INSERT INTO "Department" ("tenantId", "name")
SELECT DISTINCT ON (tm."tenantId", lower(trim(tm."department")))
  tm."tenantId",
  trim(tm."department")
FROM "TenantMember" tm
WHERE tm."department" IS NOT NULL
  AND trim(tm."department") <> ''
  AND tm."deletedAt" IS NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "TenantMember" tm
SET "primaryDepartmentId" = d."id"
FROM "Department" d
WHERE d."tenantId" = tm."tenantId"
  AND d."deletedAt" IS NULL
  AND tm."primaryDepartmentId" IS NULL
  AND tm."department" IS NOT NULL
  AND trim(tm."department") <> ''
  AND lower(trim(tm."department")) = lower(d."name");--> statement-breakpoint
INSERT INTO "MemberHierarchy" ("tenantId", "ancestorId", "descendantId", "depth")
SELECT tm."tenantId", tm."id", tm."id", 0
FROM "TenantMember" tm
ON CONFLICT ("ancestorId", "descendantId") DO NOTHING;--> statement-breakpoint
WITH RECURSIVE chain AS (
  SELECT
    tm."tenantId",
    tm."managerMemberId" AS "ancestorId",
    tm."id" AS "descendantId",
    1 AS "depth",
    ARRAY[tm."id", tm."managerMemberId"]::uuid[] AS "visited"
  FROM "TenantMember" tm
  WHERE tm."managerMemberId" IS NOT NULL
    AND tm."managerMemberId" <> tm."id"
  UNION ALL
  SELECT
    c."tenantId",
    mgr."managerMemberId" AS "ancestorId",
    c."descendantId",
    c."depth" + 1,
    c."visited" || mgr."managerMemberId"
  FROM chain c
  JOIN "TenantMember" mgr
    ON mgr."tenantId" = c."tenantId"
   AND mgr."id" = c."ancestorId"
  WHERE mgr."managerMemberId" IS NOT NULL
    AND NOT (mgr."managerMemberId" = ANY(c."visited"))
    AND c."depth" < 50
)
INSERT INTO "MemberHierarchy" ("tenantId", "ancestorId", "descendantId", "depth")
SELECT "tenantId", "ancestorId", "descendantId", "depth"
FROM chain
ON CONFLICT ("ancestorId", "descendantId") DO NOTHING;