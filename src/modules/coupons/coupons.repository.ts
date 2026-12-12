import { and, desc, eq, ilike, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { db } from '@/config/db';
import { couponRedemptions, coupons } from '@/db/schema';

import type { couponQueryDto } from './coupons.dto';

export async function listCoupons(query: z.infer<typeof couponQueryDto>) {
  const where = and(
    isNull(coupons.deletedAt),
    query.search ? ilike(coupons.code, `%${query.search}%`) : undefined,
    query.active ? eq(coupons.isActive, query.active === 'true') : undefined,
  );
  const rows = await db
    .select()
    .from(coupons)
    .where(where)
    .orderBy(desc(coupons.createdAt))
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);
  const [total] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(coupons)
    .where(where);
  return { coupons: rows, total: total?.count ?? 0 };
}
export async function getCoupon(id: string) {
  const [row] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, id), isNull(coupons.deletedAt)));
  return row;
}
export async function listRedemptions(id: string, page = 1, limit = 25) {
  return db
    .select()
    .from(couponRedemptions)
    .where(eq(couponRedemptions.couponId, id))
    .orderBy(desc(couponRedemptions.createdAt))
    .limit(limit)
    .offset((page - 1) * limit);
}
