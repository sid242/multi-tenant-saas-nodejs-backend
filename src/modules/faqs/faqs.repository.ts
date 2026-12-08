import { and, asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';

import { db } from '@/config/db';
import {
  FAQ_LOCALES,
  FAQ_SURFACES,
  faqGroups,
  faqPlacements,
  faqs,
  faqTranslations,
  platformAuditLogs,
} from '@/db/schema';
import { AppError } from '@/lib/errors';
import { revalidateFrontendTags } from '@/lib/revalidate-frontend';

import type { createFaqSchema, faqGroupSchema, updateFaqSchema } from './faqs.dto';

type Actor = { id: string; requestId?: string };
type CreateInput = z.output<typeof createFaqSchema>;
type UpdateInput = z.output<typeof updateFaqSchema>;

async function hydrateAdminFaqs(rows: Array<typeof faqs.$inferSelect>) {
  if (rows.length === 0) return [];
  const faqIds = rows.map((r) => r.id);
  const [placements, translations, groups] = await Promise.all([
    db.select().from(faqPlacements).where(inArray(faqPlacements.faqId, faqIds)),
    db.select().from(faqTranslations).where(inArray(faqTranslations.faqId, faqIds)),
    db.select().from(faqGroups).orderBy(asc(faqGroups.displayOrder), asc(faqGroups.key)),
  ]);

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const placementMap = new Map<string, Array<(typeof FAQ_SURFACES)[number]>>();
  for (const p of placements) {
    const list = placementMap.get(p.faqId) ?? [];
    list.push(p.surface);
    placementMap.set(p.faqId, list);
  }
  const translationMap = new Map<
    string,
    Partial<Record<(typeof FAQ_LOCALES)[number], { question: string; answer: string }>>
  >();
  for (const t of translations) {
    const entry = translationMap.get(t.faqId) ?? {};
    entry[t.locale] = { question: t.question, answer: t.answer };
    translationMap.set(t.faqId, entry);
  }

  return rows.map((row) => ({
    ...row,
    group: row.groupId ? (groupMap.get(row.groupId) ?? null) : null,
    surfaces: placementMap.get(row.id) ?? [],
    translations: translationMap.get(row.id) ?? {},
  }));
}

export async function listAdminFaqs(filters: {
  surface?: (typeof FAQ_SURFACES)[number];
  status?: 'draft' | 'published' | 'archived';
}) {
  const rows = await db
    .select()
    .from(faqs)
    .where(filters.status ? eq(faqs.status, filters.status) : undefined)
    .orderBy(asc(faqs.displayOrder), asc(faqs.createdAt));

  const hydrated = await hydrateAdminFaqs(rows);
  if (filters.surface) {
    return hydrated.filter((item) => item.surfaces.includes(filters.surface!));
  }
  return hydrated;
}

export async function listFaqGroups() {
  return db.select().from(faqGroups).orderBy(asc(faqGroups.displayOrder), asc(faqGroups.key));
}

export async function saveFaqGroup(input: z.output<typeof faqGroupSchema>, actor: Actor) {
  const [group] = await db
    .insert(faqGroups)
    .values(input)
    .onConflictDoUpdate({
      target: faqGroups.key,
      set: { displayOrder: input.displayOrder, isActive: input.isActive },
    })
    .returning();
  await db.insert(platformAuditLogs).values({
    actorStaffId: actor.id,
    action: 'faq.group.saved',
    targetType: 'faq_group',
    targetId: group?.id,
    requestId: actor.requestId,
  });
  return group;
}

export async function createFaq(input: CreateInput, actor: Actor) {
  const created = await db.transaction(async (tx) => {
    const existing = await tx.select({ id: faqs.id }).from(faqs);
    const [faq] = await tx
      .insert(faqs)
      .values({
        groupId: input.groupId ?? null,
        displayOrder: existing.length,
        createdByStaffId: actor.id,
        updatedByStaffId: actor.id,
      })
      .returning();
    if (!faq) throw AppError.internal('Could not create FAQ');

    const surfaces = [...new Set(input.surfaces)];
    await tx.insert(faqPlacements).values(surfaces.map((surface) => ({ faqId: faq.id, surface })));

    const translationRows: Array<{
      faqId: string;
      locale: (typeof FAQ_LOCALES)[number];
      question: string;
      answer: string;
    }> = [
      {
        faqId: faq.id,
        locale: 'en',
        question: input.translations.en.question,
        answer: input.translations.en.answer,
      },
    ];
    if (input.translations.hi?.question?.trim() && input.translations.hi?.answer?.trim()) {
      translationRows.push({
        faqId: faq.id,
        locale: 'hi',
        question: input.translations.hi.question.trim(),
        answer: input.translations.hi.answer.trim(),
      });
    }
    await tx.insert(faqTranslations).values(translationRows);

    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: 'faq.created',
      targetType: 'faq',
      targetId: faq.id,
      requestId: actor.requestId,
    });
    return faq;
  });
  return created;
}

export async function updateFaq(id: string, input: UpdateInput, actor: Actor) {
  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(faqs).where(eq(faqs.id, id)).for('update');
    if (!existing) throw AppError.notFound('FAQ not found');
    if (existing.version !== input.version)
      throw AppError.conflict('FAQ has changed; reload before saving');

    const [row] = await tx
      .update(faqs)
      .set({
        groupId: input.groupId ?? null,
        version: existing.version + 1,
        updatedByStaffId: actor.id,
      })
      .where(eq(faqs.id, id))
      .returning();

    await tx.delete(faqPlacements).where(eq(faqPlacements.faqId, id));
    const surfaces = [...new Set(input.surfaces)];
    await tx.insert(faqPlacements).values(surfaces.map((surface) => ({ faqId: id, surface })));

    await tx.delete(faqTranslations).where(eq(faqTranslations.faqId, id));
    const translationRows: Array<{
      faqId: string;
      locale: (typeof FAQ_LOCALES)[number];
      question: string;
      answer: string;
    }> = [
      {
        faqId: id,
        locale: 'en',
        question: input.translations.en.question,
        answer: input.translations.en.answer,
      },
    ];
    if (input.translations.hi?.question?.trim() && input.translations.hi?.answer?.trim()) {
      translationRows.push({
        faqId: id,
        locale: 'hi',
        question: input.translations.hi.question.trim(),
        answer: input.translations.hi.answer.trim(),
      });
    }
    await tx.insert(faqTranslations).values(translationRows);

    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: 'faq.updated',
      targetType: 'faq',
      targetId: id,
      requestId: actor.requestId,
    });
    return row;
  });
  if (updated?.status === 'published') void revalidateFrontendTags(['faqs']);
  return updated;
}

export async function changeFaqStatus(
  id: string,
  version: number,
  status: 'published' | 'draft' | 'archived',
  actor: Actor,
) {
  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(faqs).where(eq(faqs.id, id)).for('update');
    if (!existing) throw AppError.notFound('FAQ not found');
    if (existing.version !== version)
      throw AppError.conflict('FAQ has changed; reload before saving');

    const [row] = await tx
      .update(faqs)
      .set({
        status,
        publishedAt: status === 'published' ? (existing.publishedAt ?? new Date()) : existing.publishedAt,
        version: existing.version + 1,
        updatedByStaffId: actor.id,
      })
      .where(eq(faqs.id, id))
      .returning();

    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: `faq.${status === 'published' ? 'published' : status === 'draft' ? 'unpublished' : 'archived'}`,
      targetType: 'faq',
      targetId: id,
      requestId: actor.requestId,
    });
    return row;
  });
  void revalidateFrontendTags(['faqs']);
  return updated;
}

export async function deleteFaq(id: string, actor: Actor) {
  const deleted = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(faqs).where(eq(faqs.id, id)).for('update');
    if (!existing) throw AppError.notFound('FAQ not found');

    await tx.delete(faqs).where(eq(faqs.id, id));
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: 'faq.deleted',
      targetType: 'faq',
      targetId: id,
      requestId: actor.requestId,
    });
    return existing;
  });
  if (deleted.status === 'published') void revalidateFrontendTags(['faqs']);
  return { deleted: true, id: deleted.id };
}

export async function reorderFaqs(orderedIds: string[], actor: Actor) {
  await db.transaction(async (tx) => {
    for (let index = 0; index < orderedIds.length; index++) {
      const id = orderedIds[index];
      if (!id) continue;
      await tx
        .update(faqs)
        .set({ displayOrder: index, updatedByStaffId: actor.id })
        .where(eq(faqs.id, id));
    }
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: 'faq.reordered',
      targetType: 'faq',
      requestId: actor.requestId,
      metadata: { count: orderedIds.length },
    });
  });
  void revalidateFrontendTags(['faqs']);
  return { reordered: orderedIds.length };
}

export async function listPublicFaqs(
  surface: (typeof FAQ_SURFACES)[number],
  locale: (typeof FAQ_LOCALES)[number],
) {
  const rows = await db
    .select({
      id: faqs.id,
      displayOrder: faqs.displayOrder,
      groupKey: faqGroups.key,
    })
    .from(faqs)
    .innerJoin(
      faqPlacements,
      and(eq(faqPlacements.faqId, faqs.id), eq(faqPlacements.surface, surface)),
    )
    .leftJoin(faqGroups, eq(faqGroups.id, faqs.groupId))
    .where(eq(faqs.status, 'published'))
    .orderBy(asc(faqs.displayOrder), asc(faqs.createdAt));

  if (rows.length === 0) return [];
  const faqIds = rows.map((r) => r.id);
  const translations = await db
    .select()
    .from(faqTranslations)
    .where(inArray(faqTranslations.faqId, faqIds));

  const byFaq = new Map<
    string,
    Partial<Record<(typeof FAQ_LOCALES)[number], { question: string; answer: string }>>
  >();
  for (const t of translations) {
    const entry = byFaq.get(t.faqId) ?? {};
    entry[t.locale] = { question: t.question, answer: t.answer };
    byFaq.set(t.faqId, entry);
  }

  return rows
    .map((row) => {
      const map = byFaq.get(row.id);
      const chosen = (locale !== 'en' ? map?.[locale] : undefined) ?? map?.en;
      if (!chosen) return null;
      return {
        id: row.id,
        group: row.groupKey ?? null,
        question: chosen.question,
        answer: chosen.answer,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}
