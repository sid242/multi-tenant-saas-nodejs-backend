import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import { searchItemSchema, searchQueryDto } from '@/modules/search/search.dto';

/**
 * Registers search docs.
 */
export function registerSearchDocs(registry: OpenAPIRegistry): void {
  const SearchItemSchema = registry.register('SearchItem', searchItemSchema);

  const SearchResultSchema = registry.register(
    'SearchResult',
    z.object({
      query: z.string().openapi({ example: 'sarah' }),
      total: z.number().openapi({ example: 1 }),
      results: z.array(SearchItemSchema),
    }),
  );

  registry.registerPath({
    method: 'get',
    path: '/api/v1/search',
    summary: 'Global workspace search',
    description:
      'Permission-scoped command palette for workspace pages, actions, people, files, CRM, billing, organization, support, and communications.',
    tags: ['Search'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      query: searchQueryDto,
    },
    responses: {
      200: successResponse(SearchResultSchema, 'Search results matching query'),
      401: errorResponse('Unauthorized'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/platform/search',
    summary: 'Search staff-visible platform records',
    description:
      'Requires a platform staff session. Each category is filtered by its own platform permission and record policy.',
    tags: ['Search'],
    security: [{ [bearerAuth.name]: [] }],
    request: { query: searchQueryDto },
    responses: { 200: successResponse(SearchResultSchema), 401: errorResponse('Unauthorized') },
  });
}
