import { randomUUID } from 'node:crypto';
import { and, desc, eq, ilike, isNotNull } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import { blogAuthors, blogMedia, platformAuditLogs } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { createDownloadUrl, createUploadPost, putObject, readUploadBytes } from '@/lib/s3';

import { taxonomySchema, type TaxonomyInput } from './blog-taxonomy.repository';

export { taxonomySchema as authorSchema };
export async function listAuthors(page = 1, limit = 50, search = '') {
  return db
    .select({
      id: blogAuthors.id,
      name: blogAuthors.displayName,
      slug: blogAuthors.slug,
      description: blogAuthors.bio,
      isActive: blogAuthors.isActive,
    })
    .from(blogAuthors)
    .where(search ? ilike(blogAuthors.displayName, `%${search}%`) : undefined)
    .orderBy(blogAuthors.displayName, blogAuthors.id)
    .limit(limit)
    .offset((page - 1) * limit);
}
export async function saveAuthor(input: TaxonomyInput, actorId: string, id?: string) {
  try {
    return await db.transaction(async (tx) => {
      const values = {
        displayName: input.name,
        slug: input.slug,
        bio: input.description,
        isActive: input.isActive,
      };
      const [row] = id
        ? await tx.update(blogAuthors).set(values).where(eq(blogAuthors.id, id)).returning()
        : await tx.insert(blogAuthors).values(values).returning();
      if (!row) throw AppError.notFound('Author not found');
      await tx.insert(platformAuditLogs).values({
        actorStaffId: actorId,
        action: `blog.author.${id ? 'updated' : 'created'}`,
        targetType: 'blog_author',
        targetId: row.id,
      });
      return row;
    });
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
    contentType: z.enum(['image/png', 'image/jpeg']),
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
  if (width < 1 || height < 1 || width > 8000 || height > 8000 || width * height > 32000000)
    throw AppError.badRequest(
      'Use a valid PNG or JPEG up to 8000 pixels per side and 32 megapixels',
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
        search ? ilike(blogMedia.filename, `%${search}%`) : undefined,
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
