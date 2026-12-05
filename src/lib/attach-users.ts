import { inArray } from 'drizzle-orm';

import { users } from '@/db/schema/index';
import { primaryDbHandle } from '@/db/tenancy/context';

export interface UserSummary {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string;
  avatarUrl: string | null;
  status: string;
}

/**
 * Enriches a collection of tenant-scoped records with user profiles from the primary database cluster.
 * Decouples tenant databases from the central identity database, avoiding invalid cross-database SQL joins.
 */
export async function attachUsers<T extends Record<string, unknown>, KOut extends string = 'user'>(
  records: T[],
  userIdKey: keyof T = 'userId' as keyof T,
  outputKey: KOut = 'user' as KOut,
): Promise<(T & Record<KOut, UserSummary | null>)[]> {
  if (!records || records.length === 0) return [];

  const rawIds: unknown[] = records.map((r) => r[userIdKey]);
  const userIds = [
    ...new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0)),
  ];

  if (userIds.length === 0) {
    return records.map(
      (r) => ({ ...r, [outputKey]: null }) as T & Record<KOut, UserSummary | null>,
    );
  }

  const primaryDb = primaryDbHandle();
  const userRows = await primaryDb
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      avatarUrl: users.avatarUrl,
      status: users.status,
    })
    .from(users)
    .where(inArray(users.id, userIds));

  const userMap = new Map<string, UserSummary>(
    userRows.map((u) => [
      u.id,
      {
        ...u,
        name: [u.firstName, u.lastName].filter(Boolean).join(' '),
      },
    ]),
  );

  return records.map((r) => {
    const id = r[userIdKey];
    const matchedUser = id ? (userMap.get(id as string) ?? null) : null;
    return {
      ...r,
      [outputKey]: matchedUser,
    } as T & Record<KOut, UserSummary | null>;
  });
}
