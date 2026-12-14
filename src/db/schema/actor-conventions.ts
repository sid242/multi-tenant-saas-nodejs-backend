import { getTableName } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';

/** Exact compatibility exceptions: remove each entry only with its contract migration. */
export const LEGACY_ACTOR_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  Address: ['ownerId'], // Polymorphic address owner; not an actor identifier.
  EmailTemplate: ['createdById'],
  EmailTemplateVersion: ['createdById'],
  File: ['ownerId'],
  FileFolder: ['createdBy'],
  FileShare: ['createdBy'],
  FileVersion: ['createdBy'],
  Lead: ['createdBy', 'updatedBy'],
  Policy: ['createdBy', 'updatedBy'],
  ReportDefinition: ['createdBy'],
  TenantAuditPolicy: ['updatedBy'],
  TenantEntitlementOverride: ['createdBy'],
  UserGroup: ['createdBy', 'updatedBy'],
  WhatsAppCampaign: ['createdBy'],
  WhatsAppTemplate: ['createdBy', 'updatedBy'],
};

// Migration 0125 stores these staff references under the original physical column name.
const PLATFORM_STAFF_CREATORS = new Set([
  'PlatformEmailTemplate',
  'PlatformEmailTemplateVersion',
  'PlatformWhatsAppTemplate',
]);

/** Primary approval records can refer to members hosted in another database. */
const REMOTE_MEMBER_REFERENCES = new Set([
  'SupportAccessApproval.targetMemberId',
  'SupportAccessApproval.approvedByMemberId',
]);

/** Inspect actual Drizzle columns and FKs, including table-level composite references. */
export function auditActorConventions(tables: readonly PgTable[]): string[] {
  const violations: string[] = [];
  for (const table of tables) {
    const config = getTableConfig(table);
    for (const column of config.columns) {
      const name = column.name;
      const staffCreator = name === 'createdById' && PLATFORM_STAFF_CREATORS.has(config.name);
      if (
        !staffCreator &&
        /^(createdBy|updatedBy|createdById|ownerId)$/.test(name) &&
        !LEGACY_ACTOR_COLUMNS[config.name]?.includes(name)
      ) {
        violations.push(
          `${config.name}.${name}: use an explicit MemberId, StaffId or UserId actor`,
        );
      }
      if (
        (!staffCreator && !name.endsWith('MemberId')) ||
        REMOTE_MEMBER_REFERENCES.has(`${config.name}.${name}`)
      )
        continue;
      const target = staffCreator ? 'PlatformStaff' : 'TenantMember';
      const actorReference = config.foreignKeys.some((key) => {
        const reference = key.reference();
        return (
          getTableName(reference.foreignTable) === target &&
          reference.columns.some(
            (source, index) =>
              source.name === name && reference.foreignColumns[index]?.name === 'id',
          )
        );
      });
      if (!actorReference) violations.push(`${config.name}.${name}: must reference ${target}.id`);
    }
  }
  return violations.sort();
}
