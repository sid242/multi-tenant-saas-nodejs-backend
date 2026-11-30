import { and, eq, isNull, or, sql } from 'drizzle-orm';

import {
  roles,
  tenantMemberRoles,
  tenantMembers,
  users,
  userSsoIdentities,
  type TenantSsoConfig,
} from '@/db/schema';
import { primaryDbHandle } from '@/db/tenancy/context';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { AppError } from '@/lib/errors';

interface IdentityInput {
  tenantId: string;
  issuer: string;
  subject: string;
  email: string;
  name: string;
  config: TenantSsoConfig;
}

/** New shared-mode identities, membership and role are committed as one unit. */
export async function resolveSsoIdentity(input: IdentityInput) {
  const { tenantId, issuer, subject, email, name, config } = input;
  const primary = primaryDbHandle();
  const tenantDatabase = await getTenantDb(tenantId);
  return primary.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
    const [identity] = await tx
      .select()
      .from(userSsoIdentities)
      .where(
        and(
          eq(userSsoIdentities.tenantId, tenantId),
          eq(userSsoIdentities.issuer, issuer),
          eq(userSsoIdentities.subject, subject),
        ),
      )
      .limit(1);
    const [existing] = await tx
      .select()
      .from(users)
      .where(identity ? eq(users.id, identity.userId) : eq(users.email, email))
      .limit(1);
    let user = existing;
    const memberDatabase = tenantDatabase === primary ? tx : tenantDatabase;
    const [member] = user
      ? await memberDatabase
          .select()
          .from(tenantMembers)
          .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, user.id)))
          .limit(1)
      : [];
    // Never let one tenant's IdP attach an existing global account to itself.
    if (existing && (!member || member.status !== 'ACTIVE' || member.deletedAt)) {
      throw AppError.forbidden(
        'Accept a workspace invitation while signed in before using this workspace SSO',
      );
    }
    if (!user) {
      if (identity || !config.jitProvisioning)
        throw AppError.forbidden('User is not provisioned for this workspace');
      // Cross-database JIT needs a durable provisioning workflow; never half-create accounts.
      if (tenantDatabase !== primary)
        throw AppError.forbidden(
          'Provision dedicated-workspace users before their first SSO sign-in',
        );
      const [role] = await tx
        .select()
        .from(roles)
        .where(
          and(
            config.defaultRoleId
              ? eq(roles.id, config.defaultRoleId)
              : and(eq(roles.name, 'VIEWER'), isNull(roles.tenantId)),
            or(eq(roles.tenantId, tenantId), isNull(roles.tenantId)),
          ),
        )
        .limit(1);
      if (!role)
        throw AppError.forbidden(
          'Configure a valid default SSO role before enabling JIT provisioning',
        );
      const parts = name.trim().split(/\s+/);
      [user] = await tx
        .insert(users)
        .values({
          email,
          passwordHash: null,
          firstName: parts[0] ?? 'User',
          lastName: parts.slice(1).join(' '),
          emailVerifiedAt: new Date(),
          status: 'ACTIVE',
        })
        .returning();
      if (!user) throw AppError.internal('Unable to provision SSO user');
      const [createdMember] = await tx
        .insert(tenantMembers)
        .values({ tenantId, userId: user.id, status: 'ACTIVE' })
        .returning();
      if (!createdMember) throw AppError.internal('Unable to provision workspace membership');
      await tx
        .insert(tenantMemberRoles)
        .values({ tenantId, memberId: createdMember.id, roleId: role.id });
    }
    if (user.deletedAt || user.status === 'SUSPENDED' || user.status === 'DEACTIVATED')
      throw AppError.forbidden('User account is inactive');
    if (!identity) {
      await tx.insert(userSsoIdentities).values({ userId: user.id, tenantId, issuer, subject });
    }
    return user;
  });
}
