import { sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { logger } from '@/config/logger';

/**
 * Idempotent Phase 1 backfill and security audit script:
 * 1. Backfills TenantMember.primaryDepartmentId from legacy department/departmentId text fields.
 * 2. Backfills Lead.departmentScopeId from legacy Lead.departmentId text field.
 * 3. Audits UserGroupRole for any pre-existing system OWNER bindings (R1 follow-up).
 */
async function main() {
  try {
    const memberResult = await db.execute(sql`
      UPDATE "TenantMember" tm
      SET "primaryDepartmentId" = d."id",
          "updatedAt" = now()
      FROM "Department" d
      WHERE d."tenantId" = tm."tenantId"
        AND d."deletedAt" IS NULL
        AND tm."primaryDepartmentId" IS NULL
        AND (
          tm."departmentId" = d."id"::text
          OR (tm."departmentId" IS NOT NULL AND lower(tm."departmentId") = lower(COALESCE(d."code", '')))
          OR (tm."department" IS NOT NULL AND lower(tm."department") = lower(d."name"))
        )
    `);

    const leadResult = await db.execute(sql`
      UPDATE "Lead" l
      SET "departmentScopeId" = d."id",
          "updatedAt" = now()
      FROM "Department" d
      WHERE d."tenantId" = l."tenantId"
        AND d."deletedAt" IS NULL
        AND l."departmentScopeId" IS NULL
        AND l."departmentId" IS NOT NULL
        AND (
          l."departmentId" = d."id"::text
          OR lower(l."departmentId") = lower(COALESCE(d."code", ''))
          OR lower(l."departmentId") = lower(d."name")
        )
    `);

    const groupOwnerBindings = await db.execute(sql`
      SELECT ug."tenantId", ug."id" AS "groupId", ug."name" AS "groupName", r."id" AS "roleId"
      FROM "UserGroupRole" ugr
      JOIN "UserGroup" ug ON ug."id" = ugr."groupId"
      JOIN "AppRole" r ON r."id" = ugr."roleId"
      WHERE r."isSystem" = true
        AND r."code" = 'OWNER'
    `);

    logger.info(
      {
        memberRowsUpdated: memberResult.length,
        leadRowsUpdated: leadResult.length,
        groupOwnerBindingsCount: groupOwnerBindings.length,
      },
      'Backfill and group-OWNER audit completed',
    );

    if (groupOwnerBindings.length > 0) {
      logger.warn(
        { groupOwnerBindings },
        'Found existing system OWNER role bindings on user groups — review and remediate',
      );
    }
  } finally {
    await closeDb();
  }
}

void main();
