import { and, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';

import {
  announcementDismissals,
  announcements,
  changelogEntries,
  type Announcement,
  type ChangelogEntry,
  type NewAnnouncement,
  type NewChangelogEntry,
} from '@/db/schema';
import { primaryDbHandle } from '@/db/tenancy/context';

/** Finds active announcements. */
export async function findActiveAnnouncements(): Promise<Announcement[]> {
  const db = primaryDbHandle();
  const now = new Date();

  return db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.status, 'LIVE'),
        lte(announcements.startsAt, now),
        or(isNull(announcements.endsAt), gte(announcements.endsAt, now)),
      ),
    )
    .orderBy(desc(announcements.startsAt));
}

/**
 * Retrieves user dismissals.
 * @param userId - Input parameter.
 */
export async function getUserDismissals(userId: string): Promise<string[]> {
  const db = primaryDbHandle();
  const rows = await db
    .select({ announcementId: announcementDismissals.announcementId })
    .from(announcementDismissals)
    .where(eq(announcementDismissals.userId, userId));
  return rows.map((r) => r.announcementId);
}

/**
 * Handles dismiss announcement.
 * @param announcementId - Input parameter.
 * @param userId - Input parameter.
 */
export async function dismissAnnouncement(announcementId: string, userId: string): Promise<void> {
  const db = primaryDbHandle();
  await db.insert(announcementDismissals).values({ announcementId, userId }).onConflictDoNothing();
}

/** Lists all announcements. */
export async function listAllAnnouncements(): Promise<Announcement[]> {
  const db = primaryDbHandle();
  return db.select().from(announcements).orderBy(desc(announcements.createdAt));
}

/**
 * Finds announcement by id.
 * @param id - Input parameter.
 */
export async function findAnnouncementById(id: string): Promise<Announcement | null> {
  const db = primaryDbHandle();
  const [row] = await db.select().from(announcements).where(eq(announcements.id, id)).limit(1);
  return row ?? null;
}

/**
 * Creates announcement.
 * @param data - Input parameter.
 */
export async function createAnnouncement(data: NewAnnouncement): Promise<Announcement> {
  const db = primaryDbHandle();
  const [row] = await db.insert(announcements).values(data).returning();
  if (!row) throw new Error('Failed to create announcement');
  return row;
}

/**
 * Updates announcement.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updateAnnouncement(
  id: string,
  data: Partial<NewAnnouncement>,
): Promise<Announcement | null> {
  const db = primaryDbHandle();
  const [row] = await db
    .update(announcements)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(announcements.id, id))
    .returning();
  return row ?? null;
}

/**
 * Deletes announcement.
 * @param id - Input parameter.
 */
export async function deleteAnnouncement(id: string): Promise<boolean> {
  const db = primaryDbHandle();
  const result = await db
    .delete(announcements)
    .where(eq(announcements.id, id))
    .returning({ id: announcements.id });
  return result.length > 0;
}

// ─── Changelog Repository ────────────────────────────────────────────────────

/**
 * Lists changelog.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listChangelog(
  limit = 20,
  offset = 0,
): Promise<{ items: ChangelogEntry[]; total: number }> {
  const db = primaryDbHandle();
  const items = await db
    .select()
    .from(changelogEntries)
    .orderBy(desc(changelogEntries.publishedAt))
    .limit(limit)
    .offset(offset);

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(changelogEntries);
  return { items, total: countResult?.count ?? 0 };
}

/**
 * Creates changelog.
 * @param data - Input parameter.
 */
export async function createChangelog(data: NewChangelogEntry): Promise<ChangelogEntry> {
  const db = primaryDbHandle();
  const [row] = await db.insert(changelogEntries).values(data).returning();
  if (!row) throw new Error('Failed to create changelog entry');
  return row;
}

/**
 * Updates changelog.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updateChangelog(
  id: string,
  data: Partial<NewChangelogEntry>,
): Promise<ChangelogEntry | null> {
  const db = primaryDbHandle();
  const [row] = await db
    .update(changelogEntries)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(changelogEntries.id, id))
    .returning();
  return row ?? null;
}

/**
 * Deletes changelog.
 * @param id - Input parameter.
 */
export async function deleteChangelog(id: string): Promise<boolean> {
  const db = primaryDbHandle();
  const result = await db
    .delete(changelogEntries)
    .where(eq(changelogEntries.id, id))
    .returning({ id: changelogEntries.id });
  return result.length > 0;
}
