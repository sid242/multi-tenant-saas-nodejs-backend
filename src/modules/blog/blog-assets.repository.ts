import { randomUUID } from 'node:crypto';
import { and, desc, eq, ilike, isNotNull } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import { blogAuthors, blogAuthorSlugs, blogMedia, platformAuditLogs } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { revalidateFrontendTags } from '@/lib/revalidate-frontend';
import { createDownloadUrl, createUploadPost, putObject, readUploadBytes } from '@/lib/s3';

import { blogSlugSchema, escapeLike } from './blog.dto';

const optionalHttpUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Enter a valid http(s) URL')
  .optional();

export const authorSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    slug: blogSlugSchema,
    description: z.string().trim().max(500).optional(),
    isActive: z.boolean().default(true),
    staffId: z.string().uuid().nullable().optional(),
    avatarMediaId: z.string().uuid().nullable().optional(),
    jobTitle: z.string().trim().max(120).optional(),
    links: z
      .object({
        website: optionalHttpUrl,
        linkedin: optionalHttpUrl,
        x: optionalHttpUrl,
      })
      .optional(),
  })
  .strict();

export type AuthorInput = z.output<typeof authorSchema>;

export async function listAuthors(page = 1, limit = 50, search = '') {
  const rows = await db
    .select({
      id: blogAuthors.id,
      name: blogAuthors.displayName,
      slug: blogAuthors.slug,
      description: blogAuthors.bio,
      isActive: blogAuthors.isActive,
      staffId: blogAuthors.staffId,
      avatarMediaId: blogAuthors.avatarMediaId,
      jobTitle: blogAuthors.jobTitle,
      links: blogAuthors.links,
    })
    .from(blogAuthors)
    .where(search ? ilike(blogAuthors.displayName, `%${escapeLike(search)}%`) : undefined)
    .orderBy(blogAuthors.displayName, blogAuthors.id)
    .limit(limit)
    .offset((page - 1) * limit);
  return rows.map((row) => ({
    ...row,
    avatarUrl: row.avatarMediaId ? `/api/blog/media/${row.avatarMediaId}` : null,
  }));
}

export async function saveAuthor(input: AuthorInput, actorId: string, id?: string) {
  try {
    const saved = await db.transaction(async (tx) => {
      if (input.avatarMediaId) {
        const [media] = await tx
          .select({ id: blogMedia.id })
          .from(blogMedia)
          .where(and(eq(blogMedia.id, input.avatarMediaId), isNotNull(blogMedia.confirmedAt)));
        if (!media) throw AppError.badRequest('Select a verified avatar image');
      }
      const cleanLinks = input.links
        ? Object.fromEntries(
            Object.entries(input.links).filter(([, value]) => Boolean(value && value.trim())),
          )
        : undefined;
      const values = {
        displayName: input.name,
        slug: input.slug,
        bio: input.description ?? null,
        isActive: input.isActive,
        ...(input.staffId !== undefined ? { staffId: input.staffId } : {}),
        ...(input.avatarMediaId !== undefined ? { avatarMediaId: input.avatarMediaId } : {}),
        ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle || null } : {}),
        ...(input.links !== undefined
          ? { links: cleanLinks && Object.keys(cleanLinks).length > 0 ? cleanLinks : null }
          : {}),
      };
      const [row] = id
        ? await tx.update(blogAuthors).set(values).where(eq(blogAuthors.id, id)).returning()
        : await tx.insert(blogAuthors).values(values).returning();
      if (!row) throw AppError.notFound('Author not found');

      if (id) {
        await tx
          .update(blogAuthorSlugs)
          .set({ isCurrent: false })
          .where(and(eq(blogAuthorSlugs.authorId, id), eq(blogAuthorSlugs.isCurrent, true)));
      }
      const [existingSlug] = await tx
        .select()
        .from(blogAuthorSlugs)
        .where(eq(blogAuthorSlugs.slug, input.slug));
      if (existingSlug && existingSlug.authorId !== row.id) {
        throw AppError.conflict('Author slug is already reserved');
      }
      if (existingSlug) {
        await tx
          .update(blogAuthorSlugs)
          .set({ isCurrent: true })
          .where(eq(blogAuthorSlugs.slug, input.slug));
      } else {
        await tx
          .insert(blogAuthorSlugs)
          .values({ slug: input.slug, authorId: row.id, isCurrent: true });
      }

      await tx.insert(platformAuditLogs).values({
        actorStaffId: actorId,
        action: `blog.author.${id ? 'updated' : 'created'}`,
        targetType: 'blog_author',
        targetId: row.id,
      });
      return row;
    });
    await revalidateFrontendTags(['blog']);
    return saved;
  } catch (error) {
    const cause = error instanceof Error && error.cause ? error.cause : error;
    if (typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '23505')
      throw AppError.conflict('Author slug is already reserved');
    throw error;
  }
}
export const uploadMediaSchema = z
  .object({
    filename: z.string().trim().min(1).max(200),
    contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    size: z
      .number()
      .int()
      .min(1)
      .max(5 * 1024 * 1024),
    alt: z.string().trim().min(1).max(300),
  })
  .strict();
export async function requestMediaUpload(
  input: z.output<typeof uploadMediaSchema>,
  actorId: string,
) {
  const id = randomUUID();
  const key = `blog/pending/${id}`;
  const upload = await createUploadPost({
    key,
    contentType: input.contentType,
    maxBytes: 5 * 1024 * 1024,
  });
  await db.insert(blogMedia).values({ id, key, ...input, createdByStaffId: actorId });
  return { id, upload };
}
export function imageDimensions(bytes: Uint8Array, contentType: string) {
  const b = Buffer.from(bytes);
  let width = 0,
    height = 0;
  if (
    contentType === 'image/png' &&
    b.length >= 24 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    b.toString('ascii', 12, 16) === 'IHDR'
  ) {
    width = b.readUInt32BE(16);
    height = b.readUInt32BE(20);
  }
  if (contentType === 'image/jpeg' && b.length >= 4 && b[0] === 255 && b[1] === 216) {
    let offset = 2;
    while (offset + 4 < b.length) {
      if (b[offset] !== 255) break;
      const marker = b[offset + 1];
      if (marker === 217 || marker === 218) break;
      const size = b.readUInt16BE(offset + 2);
      if (size < 2 || offset + 2 + size > b.length) break;
      if (
        marker !== undefined &&
        [192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) &&
        size >= 7
      ) {
        height = b.readUInt16BE(offset + 5);
        width = b.readUInt16BE(offset + 7);
        break;
      }
      offset += size + 2;
    }
  }
  if (
    contentType === 'image/webp' &&
    b.length >= 30 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = b.toString('ascii', 12, 16);
    if (chunk === 'VP8 ' && b.length >= 30) {
      width = b.readUInt16LE(26) & 0x3fff;
      height = b.readUInt16LE(28) & 0x3fff;
    } else if (chunk === 'VP8L' && b.length >= 25) {
      const bits = b.readUInt32LE(21);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (chunk === 'VP8X' && b.length >= 30) {
      width = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
      height = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
    }
  }
  if (width < 1 || height < 1 || width > 8000 || height > 8000 || width * height > 32000000)
    throw AppError.badRequest(
      'Use a valid PNG, JPEG, or WebP up to 8000 pixels per side and 32 megapixels',
    );
  return { width, height };
}
export async function confirmMedia(id: string, actorId: string) {
  const [media] = await db
    .select()
    .from(blogMedia)
    .where(and(eq(blogMedia.id, id), eq(blogMedia.createdByStaffId, actorId)));
  if (!media) throw AppError.notFound('Upload not found');
  if (media.confirmedAt) return media;
  const bytes = await readUploadBytes(media.key);
  if (bytes.length !== media.size || bytes.length > 5 * 1024 * 1024)
    throw AppError.badRequest('Upload size does not match');
  const dimensions = imageDimensions(bytes, media.contentType);
  const key = `blog/verified/${id}`;
  await putObject(key, bytes, media.contentType);
  return db.transaction(async (tx) => {
    const [confirmed] = await tx
      .update(blogMedia)
      .set({ key, ...dimensions, confirmedAt: new Date() })
      .where(eq(blogMedia.id, id))
      .returning();
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actorId,
      action: 'blog.media.confirmed',
      targetType: 'blog_media',
      targetId: id,
    });
    return confirmed;
  });
}
export async function listMedia(page = 1, limit = 50, search = '') {
  return db
    .select({
      id: blogMedia.id,
      filename: blogMedia.filename,
      alt: blogMedia.alt,
      width: blogMedia.width,
      height: blogMedia.height,
      createdAt: blogMedia.createdAt,
    })
    .from(blogMedia)
    .where(
      and(
        isNotNull(blogMedia.confirmedAt),
        search ? ilike(blogMedia.filename, `%${escapeLike(search)}%`) : undefined,
      ),
    )
    .orderBy(desc(blogMedia.createdAt), blogMedia.id)
    .limit(limit)
    .offset((page - 1) * limit);
}
export async function mediaLocation(id: string) {
  const [media] = await db
    .select()
    .from(blogMedia)
    .where(and(eq(blogMedia.id, id), isNotNull(blogMedia.confirmedAt)));
  if (!media) throw AppError.notFound();
  return createDownloadUrl(media.key, 300, {
    contentType: media.contentType,
    disposition: 'inline',
  });
}
