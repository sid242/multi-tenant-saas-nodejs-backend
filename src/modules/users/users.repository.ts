import { desc, eq, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import { publicUser, users, type NewUser, type PublicUser } from '@/db/schema/index';
import type { ListUsersQueryDto } from '@/modules/users/users.dto';

/**
 * Finds by id.
 * @param id - Input parameter.
 */
export async function findById(id: string): Promise<PublicUser | null> {
  const [user] = await db.select(publicUser).from(users).where(eq(users.id, id)).limit(1);
  return (user as PublicUser) ?? null;
}

/**
 * Finds by email.
 * @param email - Input parameter.
 */
export async function findByEmail(email: string): Promise<PublicUser | null> {
  const [user] = await db
    .select(publicUser)
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1);
  return (user as PublicUser) ?? null;
}

/**
 * Updates by id.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updateById(id: string, data: Partial<NewUser>): Promise<PublicUser | null> {
  const [user] = await db.update(users).set(data).where(eq(users.id, id)).returning(publicUser);
  return (user as PublicUser) ?? null;
}

export interface PaginatedUsersResult {
  items: PublicUser[];
  total: number;
  page: number;
  limit: number;
}

/** Finds paginated. */
export async function findPaginated({
  page,
  limit,
}: ListUsersQueryDto): Promise<PaginatedUsersResult> {
  const [items, totalResult] = await Promise.all([
    db
      .select(publicUser)
      .from(users)
      .orderBy(desc(users.createdAt))
      .offset((page - 1) * limit)
      .limit(limit),
    db.select({ count: sql<number>`count(*)::int` }).from(users),
  ]);

  const total = totalResult[0]?.count ?? 0;
  return { items: items as PublicUser[], total, page, limit };
}

/**
 * Updates status.
 * @param id - Input parameter.
 * @param status - Input parameter.
 */
export async function updateStatus(
  id: string,
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED',
): Promise<PublicUser | null> {
  const [user] = await db
    .update(users)
    .set({ status })
    .where(eq(users.id, id))
    .returning(publicUser);
  return (user as PublicUser) ?? null;
}

/**
 * Creates managed user.
 * @param data - Input parameter.
 */
export async function createManagedUser(data: {
  email: string;
  firstName: string;
  lastName: string;
  authMethod?: 'SCIM' | 'SSO' | 'PASSWORD';
  status?: 'ACTIVE' | 'PENDING_VERIFICATION';
}): Promise<PublicUser> {
  const [user] = await db
    .insert(users)
    .values({
      email: data.email.trim().toLowerCase(),
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      passwordHash: null,
      authMethod: data.authMethod ?? 'SCIM',
      status: data.status ?? 'ACTIVE',
      emailVerifiedAt: new Date(),
    })
    .returning(publicUser);
  return user as PublicUser;
}
