import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';

import { FAQ_LOCALES, FAQ_STATUSES, FAQ_SURFACES } from '@/db/schema';

const safeAnswerHtml = (value: string) =>
  sanitizeHtml(value, {
    allowedTags: ['p', 'strong', 'em', 'u', 'ul', 'ol', 'li', 'a', 'br', 'code'],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
  }).trim();

export const faqIdParamsSchema = z.object({ id: z.string().uuid() });
export const faqVersionSchema = z.object({ version: z.number().int().positive() }).strict();

const translationSchema = z
  .object({
    question: z.string().trim().min(1).max(300),
    answer: z.string().trim().min(1).max(5000).transform(safeAnswerHtml),
  })
  .strict()
  .refine((t) => t.answer.length > 0, 'Answer content is required');

const optionalTranslationSchema = z
  .object({
    question: z.string().trim().max(300).optional(),
    answer: z
      .string()
      .trim()
      .max(5000)
      .transform(safeAnswerHtml)
      .optional(),
  })
  .strict();

export const createFaqSchema = z
  .object({
    groupId: z.string().uuid().nullable().optional(),
    surfaces: z.array(z.enum(FAQ_SURFACES)).min(1),
    translations: z
      .object({
        en: translationSchema,
        hi: optionalTranslationSchema.optional(),
      })
      .strict(),
  })
  .strict();

export const updateFaqSchema = createFaqSchema
  .extend({
    version: z.number().int().positive(),
  })
  .strict();

export const reorderFaqsSchema = z
  .object({
    orderedIds: z.array(z.string().uuid()).min(1).max(500),
  })
  .strict();

export const faqGroupSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    displayOrder: z.number().int().min(0).max(10000).default(0),
    isActive: z.boolean().default(true),
  })
  .strict();

export const faqAdminListQuerySchema = z
  .object({
    surface: z.enum(FAQ_SURFACES).optional(),
    status: z.enum(FAQ_STATUSES).optional(),
  })
  .strict();

export const faqPublicQuerySchema = z
  .object({
    surface: z.enum(FAQ_SURFACES).default('home'),
    locale: z.enum(FAQ_LOCALES).default('en'),
  })
  .strict();
