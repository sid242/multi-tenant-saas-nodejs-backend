import { and, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import { staffNotifications } from '@/db/schema';
import { AppError } from '@/lib/errors';

import type { ListNotificationsQueryDto } from './notifications.dto';

const cursorSchema = z.object({ date: z.iso.datetime(), id: z.string().uuid() });
export async function listStaffNotifications(staffId: string, query: ListNotificationsQueryDto) {
  const filters = [eq(staffNotifications.recipientStaffId, staffId)];
  filters.push(
    query.status === 'archived'
      ? isNotNull(staffNotifications.archivedAt)
      : isNull(staffNotifications.archivedAt),
  );
  if (query.status === 'unread' || query.unread) filters.push(isNull(staffNotifications.readAt));
  if (query.type) filters.push(eq(staffNotifications.type, query.type));
  if (query.cursor) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8'));
    } catch {
      throw AppError.badRequest('Invalid notification cursor');
    }
    const cursor = cursorSchema.safeParse(decoded);
    if (!cursor.success) throw AppError.badRequest('Invalid notification cursor');
    const condition = or(
      lt(staffNotifications.createdAt, new Date(cursor.data.date)),
      and(
        eq(staffNotifications.createdAt, new Date(cursor.data.date)),
        lt(staffNotifications.id, cursor.data.id),
      ),
    );
    if (condition) filters.push(condition);
  }
  const limit = query.limit ?? 20;
  const [rows, unread] = await Promise.all([
    db
      .select({
        id: staffNotifications.id,
        type: staffNotifications.type,
        title: staffNotifications.title,
        body: staffNotifications.body,
        link: staffNotifications.link,
        readAt: staffNotifications.readAt,
        archivedAt: staffNotifications.archivedAt,
        createdAt: staffNotifications.createdAt,
      })
      .from(staffNotifications)
      .where(and(...filters))
      .orderBy(desc(staffNotifications.createdAt), desc(staffNotifications.id))
      .limit(limit + 1),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(staffNotifications)
      .where(
        and(
          eq(staffNotifications.recipientStaffId, staffId),
          isNull(staffNotifications.readAt),
          isNull(staffNotifications.archivedAt),
        ),
      ),
  ]);
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    totalUnread: unread?.[0]?.count ?? 0,
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(JSON.stringify({ date: last.createdAt.toISOString(), id: last.id })).toString(
            'base64url',
          )
        : undefined,
  };
}

export async function updateStaffNotification(
  staffId: string,
  id: string,
  operation: 'read' | 'archive',
) {
  const patch = operation === 'read' ? { readAt: new Date() } : { archivedAt: new Date() };
  const [item] = await db
    .update(staffNotifications)
    .set(patch)
    .where(and(eq(staffNotifications.id, id), eq(staffNotifications.recipientStaffId, staffId)))
    .returning();
  if (!item) throw AppError.notFound('Notification not found');
  return item;
}

export async function markAllStaffNotificationsRead(staffId: string) {
  await db
    .update(staffNotifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(staffNotifications.recipientStaffId, staffId),
        isNull(staffNotifications.readAt),
        isNull(staffNotifications.archivedAt),
      ),
    );
  return { success: true };
}
