import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';

// Public URLs have a deliberately small, unambiguous character set.
export const blogSlugSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const blogIdSchema = z.object({ id: z.string().uuid() });
export const blogPostIdSchema = z.object({ postId: z.string().uuid() });
export const blogSlugParamsSchema = z.object({ slug: blogSlugSchema });
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
export const blogListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
    search: z.string().trim().max(200).optional(),
    category: blogSlugSchema.optional(),
    tag: blogSlugSchema.optional(),
    status: z.enum(['draft', 'in_review', 'scheduled', 'published', 'archived']).optional(),
    author: z.string().uuid().optional(),
    publishedFrom: z.iso.date().optional(),
    publishedTo: z.iso.date().optional(),
    sortBy: z.enum(['updated', 'created', 'published', 'title']).default('updated'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()
  .refine(
    (value) =>
      !value.publishedFrom || !value.publishedTo || value.publishedFrom <= value.publishedTo,
    { message: 'Publication end date must follow the start date', path: ['publishedTo'] },
  );

// Sanitize rich documents at the boundary; retain compatibility with paragraph documents.
const safeHtml = (value: string) =>
  sanitizeHtml(value, {
    allowedTags: [
      'span',
      'mark',
      'sub',
      'sup',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'th',
      'td',
      'caption',
      'img',
      'p',
      'h2',
      'h3',
      'h4',
      'strong',
      'em',
      'u',
      's',
      'blockquote',
      'ul',
      'ol',
      'li',
      'a',
      'br',
      'code',
      'pre',
      'hr',
    ],
    allowedAttributes: {
      a: ['href', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height', 'style', 'data-align'],
      ol: ['start', 'type'],
      ul: ['data-type'],
      li: ['data-type', 'data-checked'],
      th: ['colspan', 'rowspan', 'scope', 'style'],
      td: ['colspan', 'rowspan', 'style'],
      span: ['style'],
      mark: ['style'],
      '*': ['style'],
    },
    allowedStyles: {
      '*': {
        'text-align': [/^(left|right|center|justify)$/],
        color: [/^#[0-9a-fA-F]{3,8}$/],
        'background-color': [/^#[0-9a-fA-F]{3,8}$/],
        'font-family': [/^(Inter|Arial|Georgia|Courier New|Times New Roman)$/],
      },
    },
    transformTags: {
      h1: 'h2',
      h5: 'h4',
      h6: 'h4',
      img: (_tag, attrs) => ({
        tagName: 'img',
        attribs: {
          src: /^\/api\/blog\/media\/[0-9a-f-]{36}$/.test(attrs.src ?? '') ? (attrs.src ?? '') : '',
          alt: attrs.alt ?? '',
          ...(attrs.title ? { title: attrs.title } : {}),
          ...(attrs.width && /^\d+$/.test(attrs.width) ? { width: attrs.width } : {}),
          ...(attrs.height && /^\d+$/.test(attrs.height) ? { height: attrs.height } : {}),
          ...(attrs['data-align'] && ['left', 'center', 'right'].includes(attrs['data-align'])
            ? { 'data-align': attrs['data-align'] }
            : {}),
        },
      }),
    },
    allowedSchemes: ['http', 'https', 'mailto'],
  });
function htmlToParagraphs(html: string): string[] {
  const blocks = html
    .split(/<\/(?:p|h[1-6]|li|blockquote|div|tr)>|<br\s*\/?>|\n+/gi)
    .map((part) => sanitizeHtml(part, { allowedTags: [], allowedAttributes: {} }).trim())
    .filter((part) => part.length > 0);
  const result: string[] = [];
  for (const block of blocks) {
    for (let i = 0; i < block.length; i += 10000) {
      result.push(block.slice(i, i + 10000));
    }
  }
  return result.slice(0, 500);
}

export const blogBodySchema = z
  .union([
    z
      .object({
        paragraphs: z.array(z.string().trim().min(1).max(10000)).min(1).max(500),
        html: z.string().max(500000).optional(),
      })
      .strict(),
    z
      .object({ html: z.string().max(500000) })
      .strict()
      .transform(({ html }) => ({
        html,
        paragraphs: htmlToParagraphs(html),
      })),
  ])
  .transform((body) => ({
    ...body,
    ...(body.html === undefined ? {} : { html: safeHtml(body.html) }),
  }))
  .refine(
    (body) => body.paragraphs.some((p) => p.trim().length > 0),
    'Article content is required',
  );

export const createBlogPostSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    slug: blogSlugSchema,
    excerpt: z.string().trim().max(500).optional(),
    body: blogBodySchema,
    authorId: z.string().uuid().nullable().optional(),
    coverUrl: z
      .string()
      .regex(/^\/api\/blog\/media\/[0-9a-f-]{36}$/)
      .nullable()
      .optional(),
    coverAlt: z.string().max(300).optional(),
    featured: z.boolean().optional(),
    robotsIndex: z.boolean().optional(),
    robotsFollow: z.boolean().optional(),
    ogTitle: z.string().max(200).optional(),
    ogDescription: z.string().max(320).optional(),
    categoryIds: z.array(z.string().uuid()).max(20).default([]),
    tagIds: z.array(z.string().uuid()).max(50).default([]),
    seoTitle: z.string().trim().max(200).optional(),
    metaDescription: z.string().trim().max(320).optional(),
  })
  .strict();

export const updateBlogPostSchema = createBlogPostSchema
  .partial()
  .extend({
    version: z.number().int().positive(),
  })
  .strict();

export const scheduleBlogPostSchema = z
  .object({
    scheduledAt: z.iso.datetime({ offset: true }),
    version: z.number().int().positive(),
  })
  .strict();
