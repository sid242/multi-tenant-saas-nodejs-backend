import assert from 'node:assert/strict';
import test from 'node:test';

import {
  blogListQuerySchema,
  blogSlugSchema,
  createBlogPostSchema,
  updateBlogPostSchema,
} from '../src/modules/blog/blog.dto';

test('blog slugs accept only canonical URL segments', () => {
  for (const slug of ['hello-world', 'post-42'])
    assert.equal(blogSlugSchema.safeParse(slug).success, true);
  for (const slug of ['Hello', 'hello_world', '../hello', 'hello--world', 'hello?x=1'])
    assert.equal(blogSlugSchema.safeParse(slug).success, false);
});

test('blog DTO rejects actor and lifecycle fields supplied by the client', () => {
  const draft = { title: 'Example', slug: 'example', body: { paragraphs: ['Content'] } };
  assert.equal(createBlogPostSchema.safeParse(draft).success, true);
  assert.equal(createBlogPostSchema.safeParse({ ...draft, status: 'published' }).success, false);
  assert.equal(createBlogPostSchema.safeParse({ ...draft, createdByStaffId: 'x' }).success, false);
  assert.equal(updateBlogPostSchema.safeParse({ title: 'Changed' }).success, false);
});

test('blog pagination is bounded and filters are validated', () => {
  assert.equal(blogListQuerySchema.parse({}).limit, 12);
  assert.equal(blogListQuerySchema.safeParse({ limit: 51 }).success, false);
  assert.equal(blogListQuerySchema.safeParse({ category: '../private' }).success, false);
  assert.equal(
    blogListQuerySchema.safeParse({ publishedFrom: '2026-12-05', publishedTo: '2026-12-05' })
      .success,
    true,
  );
  assert.equal(
    blogListQuerySchema.safeParse({ publishedFrom: '2026-12-06', publishedTo: '2026-12-05' })
      .success,
    false,
  );
  assert.equal(blogListQuerySchema.safeParse({ publishedFrom: '2026-02-30' }).success, false);
});

test('rich article input removes executable HTML and unsafe URLs', () => {
  const parsed = createBlogPostSchema.parse({
    title: 'Rich post',
    slug: 'rich-post',
    body: {
      html: '<p>Hello <strong>reader</strong><script>alert(1)</script><a href="javascript:alert(1)">link</a></p>',
    },
  });
  assert.match(parsed.body.html ?? '', /<strong>reader<\/strong>/);
  assert.doesNotMatch(parsed.body.html ?? '', /script|javascript:/);
  assert.equal(
    createBlogPostSchema.safeParse({
      title: 'Empty',
      slug: 'empty',
      body: { html: '<script>x</script>' },
    }).success,
    false,
  );
});

test('editorial images only retain local library delivery URLs', () => {
  const parsed = createBlogPostSchema.parse({
    title: 'Images',
    slug: 'images',
    body: {
      html: '<p>Article</p><img src="https://tracker.example/x" onerror="alert(1)"><img src="/api/blog/media/11111111-1111-4111-8111-111111111111" alt="Safe"><h1>Inner heading</h1>',
    },
  });
  assert.doesNotMatch(parsed.body.html ?? '', /tracker|onerror|<h1>/);
  assert.match(parsed.body.html ?? '', /<h2>Inner heading/);
  assert.match(parsed.body.html ?? '', /\/api\/blog\/media/);
});

test('long HTML articles (>10k chars) split into paragraphs and survive double-parsing', () => {
  const longHtml = Array.from({ length: 120 }, (_, i) => `<p>Paragraph ${i} ${'word '.repeat(25)}</p>`).join('');
  const firstPass = createBlogPostSchema.parse({
    title: 'Long Article',
    slug: 'long-article',
    body: { html: longHtml },
  });
  const secondPass = createBlogPostSchema.parse(firstPass);
  assert.equal(secondPass.body.paragraphs.length, 120);
  assert.ok(secondPass.body.paragraphs.every((p) => p.length <= 10000));
});
