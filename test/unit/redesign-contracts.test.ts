import assert from 'node:assert/strict';
import test from 'node:test';

import { analyticsTimeSeriesDto } from '@/modules/analytics/analytics.dto';
import { leadSummaryRowDto, listLeadsQueryDto } from '@/modules/leads/leads.dto';
import { searchItemSchema, searchQueryDto } from '@/modules/search/search.dto';
import { updateTenantBrandingDto } from '@/modules/tenants/tenants.dto';

test('branding preserves omitted fields and accepts theme lengths only', () => {
  assert.deepEqual(
    updateTenantBrandingDto.parse({ primaryDarkColor: '#013', borderRadius: '12px' }),
    {
      primaryDarkColor: '#013',
      borderRadius: '12px',
    },
  );
  assert.deepEqual(updateTenantBrandingDto.parse({ borderRadius: null }), { borderRadius: null });
  assert.equal(updateTenantBrandingDto.safeParse({ borderRadius: '0; opacity: 0' }).success, false);
});

test('lead sorting is allowlisted and pipeline rows keep separate currencies', () => {
  assert.equal(listLeadsQueryDto.parse({ sortBy: 'name', sortOrder: 'asc' }).sortBy, 'name');
  assert.equal(listLeadsQueryDto.safeParse({ sortBy: 'id' }).success, false);
  assert.equal(
    leadSummaryRowDto.parse({ status: 'won', currency: null, count: 1, valueMinor: 250 }).currency,
    null,
  );
});

test('activity series distinguish missing metrics from measured zero', () => {
  const value = analyticsTimeSeriesDto.parse({
    range: '7d',
    points: [
      {
        date: '2025-09-01',
        activeMembers: 0,
        filesUploaded: null,
        apiRequests: null,
        emailsSent: 0,
        whatsappMessages: null,
      },
    ],
  });
  assert.equal(value.points[0]?.filesUploaded, null);
  assert.equal(value.points[0]?.emailsSent, 0);
});

test('search accepts organization and lead filters and platform results have category labels', () => {
  assert.deepEqual(
    searchQueryDto.parse({ q: 'sales', types: 'organization,leads,unknown' }).types,
    ['organization', 'leads'],
  );
  assert.equal(
    searchItemSchema.parse({
      id: 'post-1',
      title: 'Launch',
      category: 'Posts',
      href: '/platform/blog/example/preview',
      badge: 'draft',
    }).badge,
    'draft',
  );
});
