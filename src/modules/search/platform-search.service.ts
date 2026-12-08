import { and, asc, getTableColumns, ilike, isNull, or, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { db } from '@/config/db';
import { blogPosts, plans, platformStaff, tenants, users } from '@/db/schema';
import { escapeLike } from '@/lib/utils';
import { compilePoliciesToSqlScope } from '@/modules/access/pbac/engine/pbac.compiler';
import {
  evaluatePlatformPolicies,
  getPlatformPolicies,
} from '@/modules/access/pbac/platform-policy.service';
import {
  arePlatformPolicyConditionsValid,
  PLATFORM_POLICY_TABLES,
} from '@/modules/access/pbac/registry/platform-pbac.registry';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import type { SearchItem } from './search.dto';

type Staff = NonNullable<Request['staff']>;

async function readScope(staff: Staff, permission: string) {
  if (
    staff.roleKey !== 'SUPER_ADMIN' &&
    !staff.permissions?.some((key) => key === '*' || key === permission)
  ) {
    return sql`false`;
  }
  const policies = await getPlatformPolicies(staff.id, staff.roleId, permission);
  if (!policies.length) return undefined;
  const resource = permission.split(':')[0];
  const target = resource ? PLATFORM_POLICY_TABLES[resource] : undefined;
  if (!target) return evaluatePlatformPolicies(policies, staff.id) ? undefined : sql`false`;
  return (
    compilePoliciesToSqlScope(
      policies,
      getTableColumns(target.table),
      { userId: staff.id, roleKeys: [] },
      arePlatformPolicyConditionsValid,
    ).sqlClause ?? sql`false`
  );
}

export async function searchPlatform(staff: Staff, query: string, limit: number) {
  const pattern = `%${escapeLike(query)}%`;
  const perSource = Math.max(1, Math.ceil(limit / 5));
  const p = PLATFORM_PERMISSIONS;
  const [tenantScope, staffScope, userScope, planScope, postScope] = await Promise.all([
    readScope(staff, p.TENANTS_READ),
    readScope(staff, p.STAFF_READ),
    readScope(staff, p.USERS_READ),
    readScope(staff, p.BILLING_READ),
    readScope(staff, p.BLOG_READ),
  ]);
  const [workspaces, staffRows, userRows, planRows, posts] = await Promise.all([
    db
      .select({ id: tenants.id, title: tenants.name, slug: tenants.slug, status: tenants.status })
      .from(tenants)
      .where(and(tenantScope, or(ilike(tenants.name, pattern), ilike(tenants.slug, pattern))))
      .orderBy(asc(tenants.name), asc(tenants.id))
      .limit(perSource),
    db
      .select({
        id: platformStaff.id,
        title: platformStaff.displayName,
        email: platformStaff.email,
        status: platformStaff.status,
      })
      .from(platformStaff)
      .where(
        and(
          staffScope,
          or(ilike(platformStaff.displayName, pattern), ilike(platformStaff.email, pattern)),
        ),
      )
      .orderBy(asc(platformStaff.displayName), asc(platformStaff.id))
      .limit(perSource),
    db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        status: users.status,
      })
      .from(users)
      .where(
        and(
          userScope,
          or(
            ilike(users.firstName, pattern),
            ilike(users.lastName, pattern),
            ilike(users.email, pattern),
          ),
        ),
      )
      .orderBy(asc(users.email), asc(users.id))
      .limit(perSource),
    db
      .select({ id: plans.id, title: plans.name, key: plans.key })
      .from(plans)
      .where(and(planScope, or(ilike(plans.name, pattern), ilike(plans.key, pattern))))
      .orderBy(asc(plans.name), asc(plans.id))
      .limit(perSource),
    db
      .select({
        id: blogPosts.id,
        title: blogPosts.title,
        excerpt: blogPosts.excerpt,
        status: blogPosts.status,
      })
      .from(blogPosts)
      .where(
        and(
          postScope,
          isNull(blogPosts.deletedAt),
          or(ilike(blogPosts.title, pattern), ilike(blogPosts.excerpt, pattern)),
        ),
      )
      .orderBy(asc(blogPosts.title), asc(blogPosts.id))
      .limit(perSource),
  ]);
  const results: SearchItem[] = [
    ...workspaces.map((row): SearchItem => ({
      id: `workspace-${row.id}`,
      title: row.title,
      subtitle: row.slug,
      badge: row.status,
      category: 'Workspaces',
      href: `/platform/tenants/${row.id}`,
    })),
    ...staffRows.map((row): SearchItem => ({
      id: `staff-${row.id}`,
      title: row.title,
      subtitle: row.email,
      badge: row.status,
      category: 'Staff',
      href: '/platform/staff',
    })),
    ...userRows.map((row): SearchItem => ({
      id: `user-${row.id}`,
      title: [row.firstName, row.lastName].filter(Boolean).join(' ') || row.email,
      subtitle: row.email,
      badge: row.status,
      category: 'Users',
      href: '/platform/users',
    })),
    ...planRows.map((row): SearchItem => ({
      id: `plan-${row.id}`,
      title: row.title,
      subtitle: row.key,
      category: 'Plans',
      href: '/platform/plans',
    })),
    ...posts.map((row): SearchItem => ({
      id: `post-${row.id}`,
      title: row.title,
      subtitle: row.excerpt,
      badge: row.status,
      category: 'Posts',
      href: `/platform/blog/${row.id}/preview`,
    })),
  ].slice(0, limit);
  return { query, total: results.length, results };
}
