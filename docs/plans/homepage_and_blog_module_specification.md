# Homepage & Blog Module — Product and Technical Implementation Specification

**Audience:** Antigravity implementation agent, frontend and backend developers  
**Status:** Implemented locally; detailed status and verification in section 27  
**Date:** 5 December 2026  
**Reference:** [Propora homepage](https://propora.in/) — use as design inspiration only; do not copy its branding, copy, layout pixel-for-pixel, or assets.

---

## 1. Objective and implementation principles

Build two connected capabilities for the existing multi-tenant SaaS platform:

1. A polished public marketing homepage that explains the platform, its modules, value, security, and plans, and converts visitors into demo/trial/signup enquiries.
2. A production-grade blog/CMS module with category and tag management, editorial workflow, SEO metadata, public slug-based routes, and permanent redirect handling whenever a published URL changes.

The work must fit the existing repositories and architecture. Before implementation, inspect the current codebase, conventions, authentication, tenant resolution, database placement, permission registry, file storage, audit logging, and public route strategy. Do not create a parallel architecture or duplicate existing abstractions.

### Existing architecture assumptions to preserve

- Frontend: Next.js App Router, TypeScript strict mode, feature-oriented modules, reusable/atomic UI, React Hook Form + Zod, TanStack Query, Zustand where genuinely needed, and the existing API/BFF and HttpOnly-cookie conventions.
- Backend: Node.js, Express, TypeScript ESM, PostgreSQL, Drizzle ORM, Redis/BullMQ where already used, object storage such as S3, and existing logging/audit conventions.
- Platform and tenant scopes are separate. The central platform database is the source of platform-wide records. Tenant data may use a shared database or a dedicated database.
- Tenant resolution must use the existing trusted resolver. Never trust a tenant ID supplied by a public request body/query parameter to establish tenant context.
- Backend authorization is authoritative. Hiding a button in the frontend is not authorization.
- Use strict types; do not introduce `any`, unsafe casts, or unvalidated request payloads.
- Use existing design tokens, shadcn/ui conventions, and shared components. Avoid modifying shared primitives in a way that unexpectedly changes unrelated modules.
- Use server-side pagination, sorting, filtering, and search for admin lists.
- Include loading, empty, error, forbidden, and not-found states.
- All mutations must be validated, auditable where appropriate, and safe against duplicate/retried requests.

If an assumption differs from the current repository, inspect and follow the established implementation, then document the deviation.

---

# Part A — Public Homepage

## 2. Homepage goals and audience

The homepage is the public marketing entry point for the SaaS platform, not the authenticated admin dashboard.

### Primary audiences

- Business owners evaluating the platform.
- Platform/tenant administrators evaluating operational capabilities.
- Team managers and staff who influence purchasing.
- Existing users looking for login or product access.

### Primary conversions

1. Start free trial / Get started, if that workflow already exists.
2. Book a demo / Contact sales.
3. Explore platform modules.
4. Read educational resources and blog posts.
5. Existing customer login.

Do not invent product claims, customer logos, usage numbers, testimonials, certifications, integrations, uptime promises, or pricing. Use only verified product capabilities and approved content. If evidence is not available, render a neutral placeholder in development and omit the claim in production.

## 3. Visual direction

Create a premium, confident B2B SaaS design.

### Design principles

- Clear hierarchy: one main message, one primary CTA, one secondary CTA.
- Strong whitespace and restrained use of color.
- Use real product screenshots or carefully built UI mockups from the actual product. Avoid generic stock photography as the main hero visual.
- Use subtle gradients, soft borders, restrained shadows, and a small number of accent colors.
- Use consistent corner radii and spacing tokens.
- Use a readable sans-serif font already licensed/available in the project. Do not add a font dependency without checking the existing setup.
- Use a consistent icon library already installed in the repository.
- Motion should be subtle, optional, and respect `prefers-reduced-motion`.
- Maintain accessible contrast and visible keyboard focus.

### Suggested layout system

- Desktop content max width: approximately 1200–1320px, aligned to existing design tokens.
- Main page gutters: fluid, with a comfortable minimum on mobile.
- Desktop grid: 12 columns where useful; cards should align consistently.
- Mobile: single-column content, simplified navigation, stacked CTAs, no horizontal overflow.
- Use CSS variables/design tokens rather than one-off color values scattered across components.

### Suggested visual theme

Use the existing brand palette if one exists. Otherwise define semantic tokens rather than hardcoding colors in components:

- `--color-brand`: primary brand color.
- `--color-brand-foreground`: accessible text on brand.
- `--color-background`, `--color-surface`, `--color-muted`.
- `--color-text`, `--color-text-muted`.
- `--color-border`, `--color-success`, `--color-warning`, `--color-danger`.

A restrained blue/indigo accent can work for a B2B SaaS product, but the final values must follow the product's actual brand identity.

## 4. Homepage information architecture and section order

Implement the homepage as composable sections. Do not create one enormous page component.

### 4.1 Header and navigation

**Desktop**

- Brand logo and product name on the left.
- Navigation links: Platform/Products, Solutions or Use Cases, Pricing (only if public pricing exists), Resources, About/Contact.
- Right side: Login and primary CTA (Get started or Book a demo).
- Sticky header may be used after initial scroll; avoid excessive height.

**Mobile**

- Logo, accessible menu trigger, and one compact CTA if space permits.
- Drawer/sheet navigation with clear focus management and Escape handling.
- Do not show desktop navigation compressed into tiny text.

**Behavior**

- All links must resolve to real routes.
- Login should use the existing authentication entry point.
- CTA should use the existing onboarding/demo workflow.
- Add active/focus states and analytics events only through the existing analytics abstraction.

### 4.2 Hero section

**Purpose:** Explain what the platform is, who it helps, and why it is valuable within a few seconds.

**Content structure**

- Eyebrow: concise platform category.
- H1: outcome-led value proposition; avoid vague wording such as “Everything in one place” without context.
- Supporting paragraph: describe the target customer and the operational problem solved.
- Primary CTA: Get started / Start free trial (only if implemented).
- Secondary CTA: Book a demo / Explore platform.
- Optional small trust note, but only if factually supported.
- Right/under hero: actual product UI composition showing a meaningful dashboard or key workflow.

**Visual**

- Desktop: two-column layout, copy on one side and product preview on the other.
- Mobile: copy and CTAs first, then a cropped but readable product preview.
- Use a responsive image with explicit dimensions/aspect ratio to prevent layout shift.
- Do not embed a screenshot that contains real customer PII. Use seeded/demo data.

**Acceptance**

- H1 is unique and descriptive.
- The primary CTA is visible without scrolling on common desktop sizes.
- Hero image has useful alt text if informative; decorative imagery has empty alt text.
- No fake KPI values or fabricated activity.

### 4.3 Trust / proof strip

Use a compact strip below the hero.

Possible content, only when verified:

- Customer/company logos with permission.
- Supported business types.
- Security or compliance statements backed by evidence.
- Verified platform capability statements.

If there are no approved logos or claims, use a capability strip instead (e.g. “Role-based access”, “Multi-tenant architecture”, “Centralized administration”) only where those capabilities are already implemented and verified.

### 4.4 Platform overview

**Purpose:** Show the major product areas and how they fit together.

Use 3–6 cards, depending on the actual shipped modules. Each card contains:

- Module name.
- One-sentence outcome.
- A short list of 2–3 capabilities.
- A simple icon or product UI thumbnail.
- Link to the relevant product/feature detail page or an anchored section.

Do not expose internal implementation module names such as “RBAC engine” as marketing labels. Translate them into customer benefits, for example “Control access across teams” while keeping the detailed technical capability on a feature page.

Possible groups to validate against the actual product:

- Workspace and tenant management.
- Team members, roles, and permissions.
- Plans, subscriptions, and entitlements.
- Branding and custom domains.
- Communication and notifications.
- Audit and operational visibility.

Do not market unfinished modules as available. A roadmap label may be used only if the business explicitly wants to disclose it.

### 4.5 Problem → solution section

Use a two-column or alternating layout.

Example problem themes:

- Teams use disconnected tools and duplicate data.
- Administrators cannot clearly control who can access what.
- Managing multiple customer workspaces becomes operationally complex.
- Branding and tenant configuration are inconsistent.
- Important administrative actions are difficult to audit.

For each problem:

- State the pain clearly.
- Explain the product outcome.
- Link to the corresponding module.
- Keep each point concise and specific.

### 4.6 Workflow / “How it works”

Present a 3–5 step workflow, for example:

1. Create or onboard a workspace.
2. Configure branding, domain, and plan.
3. Invite team members and assign roles.
4. Configure modules and operational policies.
5. Monitor activity and manage the workspace.

This must reflect the actual onboarding process. If a step requires platform staff involvement, say so rather than implying self-service.

Use numbered steps with a visual connector on desktop and a vertical flow on mobile.

### 4.7 Role- or audience-based use cases

Show how different personas use the product:

- Platform owner / super administrator.
- Tenant owner / organization administrator.
- Tenant manager.
- Team member.

For each persona, explain the relevant outcome. Do not imply every role sees every module. This section is informational; real access is still controlled by backend authorization.

### 4.8 Security, control, and scale

This section should explain the platform's trust model in plain language:

- Separation between platform administration and tenant workspaces.
- Role and permission controls.
- Tenant data isolation.
- Audit visibility for sensitive operations.
- Configurable shared or dedicated data infrastructure, if that is an actual supported offering.

Only claim controls that have been implemented and tested. Avoid absolute claims such as “100% secure”.

### 4.9 Product preview / feature deep dive

Use 2–4 alternating feature panels:

- Heading and outcome.
- Short description.
- 3–4 bullets.
- Actual screenshot or mockup.
- CTA to explore the module.

Keep screenshots consistent in framing, shadow, and border treatment. Use the same seeded demo data style across the homepage.

### 4.10 Pricing / plans

Only display public pricing if pricing is approved and the application has a stable pricing model.

If pricing is quote-based or still evolving:

- Use a “Plans designed around your team” section.
- Explain what determines the plan (users, modules, tenant setup, support) only if accurate.
- CTA: Contact sales / Request a quote.
- Do not expose internal billing or entitlement configuration as public pricing.

### 4.11 FAQ

Create a short, useful FAQ (approximately 5–8 questions) covering:

- What the platform does.
- Who it is designed for.
- How workspaces/tenants are separated.
- How users and permissions are managed.
- Whether branding/custom domains are supported.
- How onboarding works.
- How to contact support or sales.

Answers must be reviewed against actual product behavior. Use accessible accordion semantics. If FAQ structured data is implemented, ensure the visible content matches the JSON-LD exactly and follow current search engine guidelines.

### 4.12 Latest insights / blog preview

Connect the homepage to the Blog module.

Display:

- Section title and short intro.
- One featured article (optional).
- 3 latest published posts.
- Each card: cover image, category label, title, short excerpt, author/date, reading time.
- Link to the full blog listing and each post's canonical slug URL.

Only show published and publicly visible articles. Exclude drafts, scheduled posts whose publish time has not arrived, archived content, and deleted content.

If no published posts exist, hide the section or show an editorially approved empty state; never show dummy content in production.

### 4.13 Final CTA and footer

**Final CTA**

- One concise headline.
- One supporting sentence.
- Primary action: Get started or Book a demo.
- Secondary contact link if appropriate.

**Footer**

- Logo and concise company description.
- Product/module links.
- Resources: Blog, Help/Docs (if available).
- Company: About, Contact, Legal.
- Social links only when official URLs are configured.
- Copyright year generated dynamically.
- Privacy policy and terms links.
- Do not add dead or placeholder links.

## 5. Homepage technical implementation

### 5.1 Routes

Suggested public routes (adapt to current route conventions):

- `/` — homepage.
- `/features` or `/platform` — platform overview, if needed.
- `/pricing` — only if pricing is public.
- `/about`
- `/contact`
- `/blog` — blog listing.
- `/blog/[slug]` — blog detail.

Do not create routes that duplicate existing pages.

### 5.2 Suggested frontend structure

Adapt to the repository's existing feature-module convention. Example only:

```text
src/
  app/
    (marketing)/
      page.tsx
      features/
        page.tsx
      blog/
        page.tsx
        [slug]/
          page.tsx
  features/
    marketing/
      components/
        marketing-header.tsx
        marketing-footer.tsx
        hero-section.tsx
        trust-strip.tsx
        platform-overview.tsx
        problem-solution-section.tsx
        workflow-section.tsx
        use-cases-section.tsx
        security-section.tsx
        feature-showcase-section.tsx
        faq-section.tsx
        latest-insights-section.tsx
        final-cta-section.tsx
      data/
        homepage-content.ts
      schemas/
        marketing-content.schema.ts
    blog/
      components/
      hooks/
      services/
      schemas/
      types/
      utils/
```

Keep page composition readable:

```tsx
export default async function HomePage() {
  const [platformOverview, latestPosts] = await Promise.all([
    getPublicPlatformOverview(),
    getLatestPublishedPosts({ limit: 3 }),
  ]);

  return (
    <>
      <MarketingHeader />
      <main>
        <HeroSection />
        <TrustStrip />
        <PlatformOverviewSection items={platformOverview} />
        <ProblemSolutionSection />
        <WorkflowSection />
        <UseCasesSection />
        <SecuritySection />
        <FeatureShowcaseSection />
        <FaqSection />
        <LatestInsightsSection posts={latestPosts} />
        <FinalCtaSection />
      </main>
      <MarketingFooter />
    </>
  );
}
```

This is illustrative. Follow the current Next.js server/client component split and API access patterns. Keep data fetching on the server where appropriate. Do not turn the whole homepage into a client component just to support a small interaction.

### 5.3 Performance and accessibility

- Prefer server-rendered public content and static generation/revalidation where suitable.
- Optimize cover and hero images using the existing image pipeline.
- Lazy-load below-the-fold images.
- Reserve image dimensions to avoid layout shift.
- Avoid autoplay video; if used, provide controls and a poster.
- Keep JavaScript minimal for public pages.
- Ensure keyboard navigation, semantic headings, form labels, focus states, contrast, and reduced-motion support.
- Measure Core Web Vitals and fix actual regressions rather than adding arbitrary optimization complexity.

---

# Part B — Blog / CMS Module

## 6. Blog module goals and scope

Build a platform-managed blog that supports editorial content about the product, industry insights, guides, release updates, and educational resources.

### Default ownership model

- Blog records are platform-owned and stored in the central platform database.
- Platform staff with the appropriate permissions manage posts, categories, tags, authors, media, and redirects.
- Public visitors can read only published, public posts.
- Tenant users do not gain blog administration access merely because they are tenant administrators.
- Tenant-specific blogs are a future extension. If the existing platform already has a strong content ownership abstraction, design around an explicit `scope`/`owner` model. Do not add unnecessary cross-database complexity now.

If tenant blogs are introduced later, each tenant's content must be scoped by trusted tenant context and must never be visible in the global platform blog unless explicitly published/shared.

## 7. Blog user journeys

### Editorial journey

1. Platform editor opens Blog Management.
2. Creates a draft post.
3. Adds title, slug, excerpt, body, cover image, author, categories, tags, SEO metadata, and optional related posts.
4. Saves draft or submits for review.
5. Reviewer approves or requests changes, if editorial review is enabled.
6. Editor schedules publication or publishes immediately, subject to permission.
7. Public listing and homepage insights section show the post after it becomes published.
8. If the slug is changed after publication, the previous slug is saved in slug history and permanently redirects to the canonical current URL.
9. If a post is unpublished or deleted, public access follows the explicit content lifecycle rules below.

### Public reader journey

1. Reader opens `/blog`.
2. Reader filters by category, searches, or paginates.
3. Reader opens `/blog/[slug]`.
4. Page displays article, author, date, reading time, category, tags, related posts, and share/copy URL actions.
5. Reader can navigate to category pages and related articles.
6. Old URLs redirect to the current canonical slug without creating redirect loops.

## 8. Blog information architecture and routes

Recommended public routes:

| Route                           | Purpose                                                               |
| ------------------------------- | --------------------------------------------------------------------- |
| `/blog`                         | Blog listing and search                                               |
| `/blog/[slug]`                  | Canonical article detail                                              |
| `/blog/category/[categorySlug]` | Category listing                                                      |
| `/blog/tag/[tagSlug]`           | Tag listing                                                           |
| `/blog/author/[authorSlug]`     | Author archive, if author pages are public                            |
| `/blog/page/[page]`             | Optional pagination route; query-based pagination may be used instead |

Admin routes should follow the existing platform admin route structure, for example:

- `/platform/blog`
- `/platform/blog/new`
- `/platform/blog/[postId]/edit`
- `/platform/blog/categories`
- `/platform/blog/tags`
- `/platform/blog/authors`
- `/platform/blog/redirects`
- `/platform/blog/media` (only if a separate media library is needed)

Do not use the public slug as the admin primary identifier. Admin edit routes should use stable post IDs.

### URL conventions

- Lowercase, hyphen-separated slugs.
- No spaces, underscores, query strings, or file extensions in slugs.
- Normalize Unicode consistently. Prefer a well-tested slug library or a shared slug utility.
- Avoid changing an existing published slug for cosmetic reasons.
- Canonical URL is always generated from the current post slug.
- All internal links must point to canonical URLs, not historical slugs.
- Category and tag slugs must be unique within their respective namespaces.
- Decide and document trailing-slash behavior once; redirects should normalize it consistently.

## 9. Blog admin screens

### 9.1 Blog dashboard/list

Display:

- Page title and “Create post” action.
- Search by title, slug, or author.
- Filters: status, category, author, publish date range.
- Sort: updated date, created date, publish date, title.
- Server-side pagination.
- Columns: title, status, author, categories, published date, updated date.
- Row actions based on permission: edit, preview, publish/unpublish, duplicate, archive, delete.
- Bulk actions only if each action has well-defined permission and audit behavior.

Statuses:

- `draft`
- `in_review`
- `scheduled`
- `published`
- `archived`

Deletion should be a separate lifecycle flag/timestamp or soft-delete state, not a status that can accidentally be confused with an unpublished draft.

### 9.2 Post editor

Use a structured editor with the following groups.

**Main content**

- Title (required).
- Slug (generated from title, editable).
- Excerpt/summary.
- Rich body content.
- Cover image.
- Optional image alt text.
- Author.
- Categories (one or more; enforce at least one only if editorial policy requires it).
- Tags (zero or more).
- Optional featured flag.
- Optional related posts.

**Publishing**

- Status.
- Publish now / schedule date and time.
- Time zone handling: store timestamps in UTC; display in the editor using the platform's configured timezone or the user's selected timezone.
- Review/approval metadata if review workflow is enabled.
- Published timestamp must be set only when the post is actually published.

**SEO**

- SEO title.
- Meta description.
- Canonical URL override only for an approved use case; default to the canonical internal URL.
- Open Graph title/description/image.
- Robots setting (`index`, `noindex`) with safe defaults.
- Optional structured data fields only if needed; generate Article/BlogPosting JSON-LD from validated content.

**Editor actions**

- Save draft.
- Preview.
- Submit for review.
- Schedule.
- Publish (permission-gated).
- Unpublish (permission-gated).
- Archive.
- View slug history.

Use autosave only if the repository can support conflict-safe draft updates. If implemented, debounce writes, show save state, handle network failure, and prevent an older autosave response from overwriting newer editor state.

### 9.3 Preview

- Preview must be authenticated and permission-checked.
- Draft preview must not be accessible to anonymous users.
- Use a short-lived signed preview token or authenticated preview route; do not expose predictable draft IDs as authorization.
- Prevent preview pages from being indexed (`noindex`, no sitemap entry).
- Preview must use the same rendering component as the public article page to avoid visual mismatch.

### 9.4 Category management

Category fields:

- Name (required).
- Slug (required, unique).
- Description.
- Optional image/icon.
- Optional parent category.
- Display order.
- Status: active/inactive.
- SEO title and meta description.
- Created/updated timestamps.
- Created by/updated by.

Category rules:

- A post can belong to multiple categories unless the product intentionally chooses a single primary category. Recommended: allow multiple categories and designate one optional primary category for breadcrumbs/SEO display.
- A category can have many posts.
- A category can optionally have a parent, allowing a hierarchy such as “Product” → “Platform Updates”.
- Limit hierarchy depth (recommended maximum 3) to avoid complex navigation and breadcrumbs.
- Prevent a category from being its own parent or a descendant of itself.
- Category slug uniqueness must be enforced at database level.
- Inactive categories cannot be newly assigned to posts, but existing published posts should not silently lose their category relationship.
- Deleting a category with posts should be blocked by default. Offer reassignment or archive/inactivate instead.
- If a category slug changes, maintain category slug history and redirect the old category URL to the new category URL.
- Category pages list only published posts and are paginated.

### 9.5 Tag management

Tag fields:

- Name.
- Slug (unique).
- Optional description.
- Status/archived timestamp.
- Created/updated timestamps.

Tag rules:

- Tags are flat; do not create nested tag hierarchies.
- A post can have many tags; a tag can belong to many posts.
- Normalize whitespace and casing for duplicate detection.
- Enforce unique normalized name and unique slug.
- Tags are optional and should not replace categories.
- Tags should describe specific topics/entities, while categories represent broad editorial sections.
- If a tag is renamed or its slug changes, retain tag slug history and redirect the old tag archive URL.
- Avoid generating indexable tag archives with only one or zero useful posts; support `noindex` or omit thin archives from sitemap according to SEO policy.

### 9.6 Authors

Recommended author model:

- Link to a platform user/staff record when the author is an internal user.
- Store a public display name, bio, avatar, and author slug separately from private account fields.
- Do not expose email, phone, internal user IDs, or private profile information publicly.
- Support a guest/brand author only if editorial requirements need it.
- Author archive pages are optional and should be enabled only when there is enough useful content.

### 9.7 Media

- Reuse the existing S3/object storage upload flow and media abstraction.
- Store object key/path, public delivery URL or CDN reference, MIME type, size, dimensions, alt text, and uploader.
- Validate MIME type by inspecting content, not only file extension.
- Enforce file size and image dimension limits.
- Generate responsive image variants if the current media pipeline supports it.
- Never store base64 image blobs in the blog post row.
- Remove or replace unused media only through a safe cleanup workflow; do not immediately delete an image still referenced by published content.
- Use a dedicated media permission or the existing file-management permission.

---

## 10. Slug generation, history, and permanent redirects

This is a critical requirement. Slug history must be durable and redirect behavior must be deterministic.

### 10.1 Slug generation

When an editor enters a title:

1. Generate a suggested slug from the title.
2. Normalize to lowercase and hyphen-separated format.
3. Remove unsupported punctuation and collapse repeated separators.
4. Validate length and allowed characters.
5. Check uniqueness on the server.
6. If already used by another post, suggest a deterministic suffix (for example `-2`) or ask the editor to choose another.
7. The server must re-check uniqueness inside a transaction; frontend validation alone is insufficient.

Do not silently overwrite an existing slug or redirect one post's slug to another post.

### 10.2 When to create slug history

- A new draft may change its slug without creating a public redirect history entry because the URL has not been published.
- When a post has ever been publicly published, every change from its previous canonical slug must create a history/redirect record.
- If a published post is renamed multiple times, all previous slugs must redirect to the latest canonical slug.
- The old slug must never be assigned to a different post while its redirect record exists.
- Slug change and history insertion must happen atomically in one database transaction.

### 10.3 Redirect behavior

Example:

```text
/blog/old-title       -> /blog/new-title       (301)
/blog/older-title     -> /blog/new-title       (301)
/blog/new-title       -> 200 canonical article
```

Recommended response:

- Use HTTP `301 Moved Permanently` for stable, deliberate slug changes.
- Use `308 Permanent Redirect` only if the application's routing conventions require method preservation; public article URLs are GET/HEAD, so 301 is generally sufficient.
- Redirect directly to the latest canonical URL, not through a chain of historical slugs.
- Preserve query parameters only when they are safe and meaningful. Strip tracking parameters from canonical output; do not let arbitrary query parameters change the redirect destination.
- Use relative same-origin destinations generated by the server. Never allow an editor-controlled external redirect target for slug history.

### 10.4 Redirect resolution algorithm

For `GET /blog/:slug`:

1. Normalize the incoming slug according to the route policy.
2. Look up an active, non-deleted published post by current slug.
3. If found, render the post and set canonical URL.
4. Otherwise, look up the slug in post slug history.
5. If a valid history entry points to a published post, redirect directly to that post's current slug.
6. If the target post is draft, in review, scheduled but not yet published, archived, deleted, or otherwise not public, do not reveal its existence. Return the appropriate public 404/410 behavior.
7. If no current post or history record exists, return 404.
8. Detect corrupt/self-referential mappings and fail closed with logging rather than redirecting indefinitely.

A historical slug is not permission to reveal a private/draft article.

### 10.5 Slug reuse policy

Never reuse a historical post slug for a different post. This prevents ambiguous redirects and broken backlinks.

If the business requires slug reuse, it needs an explicit migration process that archives or removes the old redirect only after impact review. Default policy: no reuse.

### 10.6 Category and tag slug history

Apply the same principle to category and tag archive URLs:

- `category_slug_history`
- `tag_slug_history`

Alternatively, implement a generic redirect table with resource type and resource ID. Use one design consistently; do not create both generic and specialized history systems without a concrete need.

### 10.7 Generic redirect table option

A generic table can support post, category, and tag redirects:

```text
content_slug_redirects
- id
- resource_type       // post | category | tag
- resource_id         // stable UUID of the resource
- old_slug
- created_at
- created_by
- redirect_status     // active | retired
```

Important: a slug is unique within a route namespace, not necessarily globally. Use a namespace key such as:

- `blog-post`
- `blog-category`
- `blog-tag`

Unique constraint: `(namespace, old_slug)`.

On lookup, resolve `resource_id` and read the current slug from the resource table. This naturally redirects old slugs directly to the latest slug and avoids updating every history row after each rename.

For a post route `/blog/:slug`, the namespace is `blog-post`. For category and tag paths, use their own namespaces.

### 10.8 Post lifecycle and old URLs

Define behavior explicitly:

| Post state                        | Current slug URL                     | Historical slug URL                      |
| --------------------------------- | ------------------------------------ | ---------------------------------------- |
| Draft                             | 404                                  | 404                                      |
| In review                         | 404                                  | 404                                      |
| Scheduled, publish time in future | 404                                  | 404                                      |
| Published                         | 200                                  | 301 to current slug                      |
| Archived/unpublished              | 404 or 410 based on policy           | 404 or 410; never expose private content |
| Soft-deleted                      | 404 or 410 based on retention policy | 404 or 410                               |

Recommended default: public 404 for content that is no longer public unless the business intentionally wants a 410 Gone response. Avoid disclosing internal status.

---

## 11. Data model proposal (PostgreSQL + Drizzle)

Inspect the existing schema naming, ID type, timestamp conventions, audit columns, and migration patterns before implementation. The following is a logical model, not a mandate to duplicate existing tables.

### 11.1 `blog_posts`

Suggested fields:

- `id` UUID primary key.
- `title` varchar, required.
- `slug` varchar, required.
- `excerpt` text, nullable.
- `body` JSONB or the existing rich-text document representation, required.
- `body_html` only if the project intentionally stores sanitized rendered HTML; do not trust editor-generated HTML.
- `cover_media_id` UUID, nullable.
- `cover_alt_text` varchar, nullable.
- `author_id` UUID, nullable or required according to policy.
- `primary_category_id` UUID, nullable.
- `status` enum/check constraint.
- `is_featured` boolean default false.
- `published_at` timestamptz, nullable.
- `scheduled_at` timestamptz, nullable.
- `archived_at` timestamptz, nullable.
- `seo_title` varchar, nullable.
- `meta_description` varchar, nullable.
- `canonical_url` varchar, nullable; validated and restricted to approved use cases.
- `og_title`, `og_description`, `og_image_media_id`.
- `robots_index` boolean default true.
- `robots_follow` boolean default true.
- `created_by`, `updated_by`.
- `created_at`, `updated_at`.
- `deleted_at` nullable for soft deletion.
- Optional `version` integer for optimistic concurrency.

Constraints/indexes:

- Unique current slug among non-deleted posts.
- Index `(status, published_at DESC)` for public listing.
- Index `updated_at DESC` for admin list.
- Index `author_id`, `primary_category_id` as needed.
- Check valid status values.
- Check scheduled/published timestamp consistency.
- Use partial indexes where supported and consistent with the existing Drizzle version.

### 11.2 `blog_categories`

- `id` UUID primary key.
- `name` varchar required.
- `slug` varchar required.
- `description` text nullable.
- `parent_id` UUID nullable self-reference.
- `image_media_id` UUID nullable.
- `display_order` integer default 0.
- `is_active` boolean default true.
- `seo_title`, `meta_description`.
- `created_by`, `updated_by`.
- `created_at`, `updated_at`.
- `deleted_at` nullable if soft delete is used.

Constraints/indexes:

- Unique slug for non-deleted categories.
- Parent FK with restrictive delete behavior.
- Prevent self-parenting in service validation; use database constraints/triggers only if the project already uses them for hierarchy integrity.
- Index `parent_id`, `display_order`.

### 11.3 `blog_post_categories`

Many-to-many relation:

- `post_id` FK.
- `category_id` FK.
- `is_primary` boolean default false, if primary category is modeled here instead of on `blog_posts`.
- `created_at`.
- Composite primary key `(post_id, category_id)`.
- Ensure a post has at most one primary category (partial unique index if supported).

Choose either `primary_category_id` on post or `is_primary` on the join table. Do not maintain both as competing sources of truth.

### 11.4 `blog_tags`

- `id` UUID primary key.
- `name` varchar required.
- `normalized_name` varchar required.
- `slug` varchar required.
- `description` text nullable.
- `is_active` boolean default true.
- `created_at`, `updated_at`, `deleted_at`.

Constraints/indexes:

- Unique normalized name.
- Unique active slug.
- Index on slug.

### 11.5 `blog_post_tags`

- `post_id` FK.
- `tag_id` FK.
- `created_at`.
- Composite primary key `(post_id, tag_id)`.

### 11.6 `blog_authors`

Use this table only if the current user model cannot safely provide public author profiles.

- `id` UUID primary key.
- `platform_user_id` UUID nullable FK to platform user.
- `display_name` varchar required.
- `slug` varchar required.
- `bio` text nullable.
- `avatar_media_id` UUID nullable.
- `is_active` boolean default true.
- `created_at`, `updated_at`.

Ensure one author identity strategy is authoritative. Do not duplicate sensitive user profile data.

### 11.7 `content_slug_redirects`

Recommended generic redirect model:

- `id` UUID primary key.
- `namespace` varchar required (`blog-post`, `blog-category`, `blog-tag`).
- `resource_id` UUID required.
- `old_slug` varchar required.
- `created_at`.
- `created_by`.
- Optional `retired_at`/`retired_by` if redirect retirement is supported.

Constraints:

- Unique `(namespace, old_slug)`.
- Index `(namespace, resource_id)`.
- Validate the resource exists in the correct table for its namespace in the service layer or use separate typed history tables if stronger FK enforcement is preferred.

Do not use a polymorphic `resource_id` without understanding that a conventional foreign key cannot enforce references across multiple tables. If referential integrity is a hard requirement, use separate `blog_post_slug_history`, `blog_category_slug_history`, and `blog_tag_slug_history` tables with real foreign keys.

### 11.8 Optional `blog_revisions`

Add if editorial history/version recovery is required:

- `id`, `post_id`, `version_number`.
- Snapshot of title, slug, excerpt, body, metadata, categories/tags as needed.
- `created_by`, `created_at`, `change_summary`.
- Unique `(post_id, version_number)`.

Avoid storing a full revision for every keystroke. Create revisions on meaningful saves, publish transitions, or explicit checkpoints.

### 11.9 Optional `blog_post_relations`

If related posts are manually curated:

- `post_id`, `related_post_id`, `display_order`, `created_at`.
- Composite uniqueness.
- Prevent self-relations.
- Only return published related posts publicly.

### 11.10 Database ownership and tenant isolation

Default implementation:

- Place platform blog tables in the central platform database.
- Do not put global marketing blog data in a tenant database.
- Do not allow tenant DB selection from an untrusted request field.
- If tenant blogs are later supported, add an explicit ownership/scope design and ensure all queries include trusted tenant scope. Do not silently make global blog tables tenant-aware without a migration and authorization review.

---

## 12. Permissions and authorization

Integrate with the existing permission registry and PBAC/RBAC design. Do not create a separate blog-only authorization engine.

Suggested permission keys (adapt naming to the current registry):

| Permission                        | Description                     |
| --------------------------------- | ------------------------------- |
| `platform.blog.read`              | View blog management            |
| `platform.blog.create`            | Create drafts                   |
| `platform.blog.update`            | Edit posts                      |
| `platform.blog.delete`            | Soft-delete posts               |
| `platform.blog.publish`           | Publish/unpublish posts         |
| `platform.blog.schedule`          | Schedule publication            |
| `platform.blog.review`            | Approve/request changes         |
| `platform.blog.manage_categories` | Manage categories               |
| `platform.blog.manage_tags`       | Manage tags                     |
| `platform.blog.manage_authors`    | Manage author profiles          |
| `platform.blog.manage_media`      | Upload/select blog media        |
| `platform.blog.manage_redirects`  | Inspect/manage redirect records |
| `platform.blog.view_audit`        | View editorial audit events     |

Authorization rules:

- These are platform-scoped permissions.
- Tenant roles/groups must not grant platform blog management.
- A user must have the correct scope and permission for every write action.
- Publish and delete should be separate from ordinary update permissions.
- If the existing PBAC engine evaluates policies, enforce relevant context server-side (actor, platform scope, resource state, operation).
- Never accept `createdBy`, `updatedBy`, `publishedBy`, or scope ownership from the client; derive actor and scope from authenticated server context.
- Public read endpoints expose only public published content and a safe DTO.
- Preview endpoints require authenticated authorization and must not be cacheable publicly.

Suggested audit events:

- `blog.post.created`
- `blog.post.updated`
- `blog.post.slug_changed`
- `blog.post.submitted_for_review`
- `blog.post.approved`
- `blog.post.published`
- `blog.post.scheduled`
- `blog.post.unpublished`
- `blog.post.archived`
- `blog.post.deleted`
- `blog.category.created/updated/archived`
- `blog.tag.created/updated/archived`
- `blog.redirect.created/retired`

Audit metadata should capture actor, resource ID, scope, timestamp, request/correlation ID, and a safe summary of changed fields. Do not log full article body or private data unnecessarily.

---

## 13. Backend API design

Follow the existing `/api/v1` or equivalent route convention. Names below are examples to align with the current API style.

### 13.1 Admin post endpoints

| Method   | Endpoint                                           | Purpose                        |
| -------- | -------------------------------------------------- | ------------------------------ |
| `GET`    | `/platform/blog/posts`                             | Paginated/searchable post list |
| `POST`   | `/platform/blog/posts`                             | Create draft                   |
| `GET`    | `/platform/blog/posts/:postId`                     | Get editor detail              |
| `PATCH`  | `/platform/blog/posts/:postId`                     | Update draft/content           |
| `DELETE` | `/platform/blog/posts/:postId`                     | Soft delete                    |
| `POST`   | `/platform/blog/posts/:postId/preview`             | Create/resolve preview         |
| `POST`   | `/platform/blog/posts/:postId/submit-review`       | Submit for review              |
| `POST`   | `/platform/blog/posts/:postId/approve`             | Approve review                 |
| `POST`   | `/platform/blog/posts/:postId/publish`             | Publish immediately            |
| `POST`   | `/platform/blog/posts/:postId/schedule`            | Schedule publication           |
| `POST`   | `/platform/blog/posts/:postId/unpublish`           | Unpublish                      |
| `POST`   | `/platform/blog/posts/:postId/archive`             | Archive                        |
| `GET`    | `/platform/blog/posts/:postId/slug-history`        | Read slug history              |
| `GET`    | `/platform/blog/posts/:postId/revisions`           | Read revisions if supported    |
| `POST`   | `/platform/blog/posts/:postId/restore/:revisionId` | Restore revision if supported  |

Use `PATCH` for partial edits and explicit action endpoints for lifecycle transitions. Do not let a generic update endpoint set `status=published` unless it performs all publish validation and authorization.

### 13.2 Category endpoints

- `GET /platform/blog/categories`
- `POST /platform/blog/categories`
- `GET /platform/blog/categories/:categoryId`
- `PATCH /platform/blog/categories/:categoryId`
- `POST /platform/blog/categories/:categoryId/archive`
- `GET /platform/blog/categories/:categoryId/slug-history`

### 13.3 Tag endpoints

- `GET /platform/blog/tags`
- `POST /platform/blog/tags`
- `PATCH /platform/blog/tags/:tagId`
- `POST /platform/blog/tags/:tagId/archive`

### 13.4 Public endpoints

- `GET /public/blog/posts` — pagination, search, category/tag filters.
- `GET /public/blog/posts/:slug` — resolve canonical slug or redirect.
- `GET /public/blog/categories` — active categories with published post counts.
- `GET /public/blog/categories/:slug/posts`.
- `GET /public/blog/tags/:slug/posts`.
- `GET /public/blog/authors/:slug/posts` if author archives are enabled.
- `GET /public/blog/featured` — optional homepage featured content.
- `GET /public/blog/sitemap` or integrate with the existing sitemap service.

Public API DTOs must never return internal IDs/fields that are not needed, author email, audit metadata, draft data, internal storage credentials, or unpublished content.

### 13.5 API validation and error contract

Use the project's existing validation library (Zod or equivalent) for:

- Params.
- Query strings.
- Request bodies.
- Rich-text document structure.
- Slug syntax.
- Category hierarchy.
- Status transitions.
- Date/time ranges.
- Pagination limits.

Use a consistent error format:

- `400` invalid input.
- `401` unauthenticated.
- `403` authenticated but not permitted.
- `404` unknown or non-public resource.
- `409` slug/name conflict or invalid state transition.
- `422` semantically invalid content, if this is the existing convention.
- `429` rate limited where appropriate.
- `500` unexpected server error with correlation ID.

Never return stack traces or database errors to public clients.

---

## 14. Publishing and scheduling behavior

### Publish validation

Before publication:

- Title is present and within configured length.
- Slug is valid and unique.
- Body has meaningful content.
- Required author/category/cover fields are present according to editorial policy.
- Rich text contains only supported node types and safe attributes.
- SEO metadata is length-checked.
- No unresolved required review state.
- The publishing actor has permission.
- Any scheduled timestamp is valid.

### Scheduled publishing

- Store `scheduled_at` in UTC.
- A BullMQ job may be used if already available.
- The job must re-read the post and confirm it is still scheduled, not deleted, and still due before publishing.
- Make the operation idempotent. Duplicate job delivery must not publish twice or create duplicate audit events.
- If the job fails, use the existing retry/backoff and dead-letter/failed-job observability.
- A periodic reconciliation task can identify overdue scheduled posts that were not published due to worker downtime.
- Public listing must also filter `published_at <= now()` so a scheduling bug cannot expose future content.

### Unpublishing

- Requires publish permission.
- Preserve slug history.
- Remove from public listing and sitemap.
- Invalidate/revalidate caches.
- Existing URL behavior follows the lifecycle table in section 10.8.
- Record actor, reason (optional but recommended), and timestamp.

---

## 15. Rich-text editor and content safety

Use the editor already present in the repository if it meets requirements. If no editor exists, choose a maintained rich-text editor that supports structured JSON output and safe rendering.

Required capabilities:

- Headings with a controlled hierarchy.
- Paragraphs.
- Bold/italic/underline.
- Ordered/unordered lists.
- Links.
- Images with alt text/caption.
- Quotes.
- Code blocks only if relevant to product tutorials.
- Tables only if they can be rendered accessibly and responsively.
- Embeds only from an explicit provider allowlist.

Security:

- Prefer storing a structured document (JSON) over arbitrary raw HTML.
- Validate allowed node types and attributes on the backend.
- Sanitize HTML if HTML is generated/stored.
- Block `javascript:` and unsafe URL schemes.
- Use an allowlist for embeds and external media.
- Render external links safely (`rel="noopener noreferrer"` where appropriate).
- Do not execute arbitrary scripts, inline event handlers, or user-provided HTML.
- Protect uploads against MIME spoofing and oversized payloads.
- Consider server-side content sanitization before publishing, not only at render time.

---

## 16. Public blog UX and page design

### 16.1 Blog listing page `/blog`

Recommended composition:

1. Shared marketing header.
2. Blog hero: “Insights, guides and product updates” or approved equivalent.
3. Search input.
4. Category navigation/chips.
5. Featured article block.
6. Responsive article grid.
7. Pagination or “Load more” with crawlable links.
8. Newsletter signup only if a real consent and subscription workflow exists.
9. Shared footer.

Article card:

- Cover image with fixed aspect ratio.
- Category.
- Title (clamp to 2–3 lines).
- Short excerpt.
- Author/date/reading time.
- Entire card should not create nested interactive controls; use a single clear article link or carefully separated links.

### 16.2 Category page

- Breadcrumb: Home → Blog → Category.
- Category name and description.
- Optional category image.
- Published articles for that category.
- Pagination.
- SEO title/description.
- Empty state that does not expose drafts.

### 16.3 Tag page

- Breadcrumb: Home → Blog → Tag.
- Tag name and optional description.
- Published articles associated with the tag.
- Consider `noindex` for thin tag archives.

### 16.4 Article detail page `/blog/[slug]`

Recommended composition:

1. Marketing header.
2. Breadcrumbs.
3. Category label(s).
4. H1 title.
5. Excerpt/deck.
6. Author, published date, updated date if materially updated, reading time.
7. Cover image and alt text.
8. Article body with a readable measure.
9. Optional table of contents generated from valid headings.
10. Share/copy link controls.
11. Tags.
12. Related articles.
13. CTA relevant to the platform.
14. Footer.

Reading experience:

- Article body width should be narrower than the full page content width.
- Use readable line length and generous paragraph spacing.
- Keep heading levels semantic.
- Images must be responsive and have alt text.
- Tables and code blocks must work on mobile.
- Provide clear focus styles and keyboard-operable controls.

### 16.5 Not-found and redirect states

- Unknown slug: branded 404 page.
- Historical slug: HTTP redirect to current canonical URL.
- Draft preview: authenticated preview only.
- Unpublished/deleted content: 404 or 410 according to policy.
- Do not render a client-side redirect after returning 200 for an old slug. The server/Next.js route should issue the actual HTTP redirect.

---

## 17. SEO, metadata, sitemap, and indexing

### Per-post SEO

- Unique title and meta description.
- Canonical URL.
- Open Graph metadata.
- Social preview image.
- Article/BlogPosting JSON-LD generated from validated data.
- Author and published/modified dates where accurate.
- Correct robots directives.
- Descriptive image alt text.

### Canonical rules

- The current post slug is the canonical URL.
- Historical slug URLs return a redirect, not a duplicate page with a canonical tag.
- Do not allow arbitrary canonical URLs without a controlled business case and validation.
- Category and tag pages have their own canonical URL.
- Search/filter query URLs should not create unlimited indexable duplicates.

### Sitemap

Include only:

- Published posts whose publish time has arrived.
- Active category pages that meet indexability rules.
- Active tag pages only if they meet content-quality/indexing policy.
- Public author pages if enabled and useful.

Exclude:

- Draft, in-review, scheduled-future, archived, deleted, and preview pages.
- Admin pages.
- Search results and arbitrary filter combinations.
- Redirect-only historical slugs.

Use `lastmod` based on meaningful public content changes, not every admin metadata update. Integrate with the existing sitemap infrastructure instead of creating a competing sitemap generator.

### Structured data

Generate `BlogPosting`/`Article` JSON-LD with:

- headline.
- description.
- image.
- author.
- datePublished.
- dateModified.
- mainEntityOfPage.

Only emit fields that are actually known. JSON-LD must match visible content. Do not invent ratings, reviews, or organization claims.

### Caching and revalidation

- Public published content can be cached/revalidated.
- Admin and preview responses must not be publicly cached.
- On publish/update/unpublish/slug change/category/tag change, invalidate affected listing, detail, category, tag, homepage insight, and sitemap paths/tags.
- Ensure a slug redirect is not hidden by stale cache.
- If using Next.js ISR/revalidation, connect backend mutation events or the existing cache invalidation strategy.
- Public detail should resolve redirects before serving stale cached content.

---

## 18. Search, filters, and pagination

Public blog listing:

- Search title and excerpt initially; full-body search only if a proper indexed search implementation exists.
- Filter by category and tag.
- Sort newest first by default.
- Optional featured-first ordering only when editorially configured.
- Server-side pagination with a bounded page size.
- Stable sort tie-breaker (for example `published_at DESC, id DESC`).
- Validate page/limit; cap maximum page size.
- Preserve filters in URL query parameters so links are shareable.
- Avoid exposing unpublished counts or drafts in category/tag counts.

Admin list:

- Search title, slug, author.
- Filter status, category, author, date range.
- Sort by updated/published/created/title.
- Server-side pagination.
- Persist filters in the URL if that matches existing admin list patterns.

---

## 19. Frontend module structure

Example only; adapt to existing conventions:

```text
src/
  app/
    (marketing)/
      page.tsx
      blog/
        page.tsx
        [slug]/
          page.tsx
        category/
          [categorySlug]/
            page.tsx
        tag/
          [tagSlug]/
            page.tsx
    (platform)/
      platform/
        blog/
          page.tsx
          new/
            page.tsx
          [postId]/
            edit/
              page.tsx
          categories/
            page.tsx
          tags/
            page.tsx
  features/
    blog/
      api/
        blog-admin.api.ts
        blog-public.api.ts
      components/
        post-table.tsx
        post-editor-form.tsx
        rich-text-editor.tsx
        post-status-badge.tsx
        category-selector.tsx
        tag-selector.tsx
        media-picker.tsx
        seo-fields.tsx
        slug-history-panel.tsx
        blog-card.tsx
        blog-grid.tsx
        blog-search.tsx
        blog-category-nav.tsx
        article-content.tsx
        article-header.tsx
        related-posts.tsx
      hooks/
      schemas/
      services/
      types/
      utils/
```

Rules:

- Keep public and admin API clients separate if their auth/cache requirements differ.
- Keep server-only secrets and privileged API calls out of client bundles.
- Use shared UI primitives for buttons, dialogs, inputs, tables, and dropdowns.
- Keep business rules in services/domain functions, not in React components.
- Avoid duplicating slug normalization logic; use a shared, tested utility but always validate on the backend.
- Avoid large nested conditional render trees; use clear state maps or small components.

---

## 20. Backend module structure

Example only; adapt to current Express feature-module conventions:

```text
src/
  modules/
    blog/
      blog.routes.ts
      blog.controller.ts
      blog.service.ts
      blog.repository.ts
      blog.validation.ts
      blog.types.ts
      blog.permissions.ts
      blog.constants.ts
      posts/
      categories/
      tags/
      authors/
      redirects/
      publishing/
      public/
```

Responsibilities:

- Routes: HTTP route registration and middleware.
- Controller: request/response mapping only.
- Validation: schemas and parsing.
- Service: business rules, state transitions, transaction orchestration.
- Repository: Drizzle queries and persistence.
- Permissions: integrate with the central authorization registry; do not duplicate the engine.
- Publishing: scheduling and idempotent publish operation.
- Public: safe read DTOs and slug resolution.

Do not create one giant `blog.service.ts` with every category, tag, post, media, and redirect behavior. Split by domain where complexity justifies it, while avoiding needless layers for trivial operations.

---

## 21. Operational and security requirements

- Rate-limit public search and any anonymous write endpoint.
- Newsletter/contact forms must use the existing form protection, consent, and spam controls.
- Validate and sanitize rich text server-side.
- Validate upload size, MIME, dimensions, and ownership.
- Restrict preview endpoints.
- Use least-privilege permissions.
- Prevent IDOR by checking platform scope and resource ownership on every admin request.
- Use transactions for post save + category/tag associations + slug history.
- Use optimistic concurrency or version checks to prevent two editors silently overwriting one another.
- Use idempotency for scheduled publish jobs and any retryable mutation.
- Log correlation IDs and meaningful errors.
- Do not log access tokens, cookies, full post body, or private author data.
- Ensure public APIs do not reveal draft existence.
- Ensure platform blog endpoints cannot be called with tenant context to bypass platform permissions.
- Apply CSRF protection to cookie-authenticated state-changing endpoints according to the existing API architecture.
- Set secure cache headers for preview/admin endpoints.
- Keep secrets and storage credentials server-side.

---

## 22. Testing strategy

### 22.1 Unit tests

Test:

- Slug generation and normalization.
- Slug uniqueness conflict handling.
- Slug history creation only after public publication.
- Multiple slug changes redirect directly to latest slug.
- Redirect namespace isolation (post vs category vs tag).
- Redirect loop/corrupt mapping handling.
- Category hierarchy depth and cycle prevention.
- Tag normalization and duplicate detection.
- Status transition rules.
- Publish validation.
- Reading time calculation.
- Public DTO sanitization.
- Rich-text node allowlist and unsafe URL rejection.

### 22.2 Integration tests

Test:

- Create draft → update → preview.
- Submit review → approve → publish.
- Publish → rename slug → old slug returns HTTP 301 to new slug.
- Rename multiple times → every historic slug redirects directly to latest slug.
- Draft slug changes do not create public redirect records.
- Scheduled post is not public before scheduled time.
- Scheduled worker publishes exactly once under duplicate job delivery.
- Unpublish removes post from listing and sitemap.
- Category assignment and category archive behavior.
- Tag assignment and tag rename behavior.
- Media ownership and upload validation.
- Permission enforcement for every admin mutation.
- Tenant users cannot manage platform blog without platform scope/permission.
- Public endpoints cannot retrieve drafts, previews, archived, or deleted content.
- Search, filters, pagination, and stable ordering.
- Cache invalidation after publish, unpublish, and slug change.

### 22.3 Frontend tests

Test:

- Homepage section rendering and CTA destinations.
- Responsive navigation and keyboard behavior.
- Blog list filters and pagination.
- Editor validation and save states.
- Permission-based action visibility.
- Preview access behavior.
- Slug history panel.
- Empty/loading/error/forbidden states.
- Article rendering for every supported rich-text node.
- 404 and redirect behavior at route level.

### 22.4 End-to-end scenarios

1. Platform editor creates and publishes a post.
2. Anonymous visitor sees it on `/blog` and homepage insights.
3. Visitor opens the article by slug.
4. Editor changes the published slug.
5. Old slug returns a real HTTP 301 to the new slug.
6. Second slug change still redirects the first and second old URLs directly to the latest URL.
7. Editor unpublishes the article; public listing and sitemap no longer expose it.
8. Tenant administrator attempts to call platform blog APIs and receives 403.
9. Unauthorized platform staff attempts to publish and receives 403.
10. Scheduled article is not visible before publish time and becomes visible after the worker succeeds.

---

## 23. Implementation phases

### Phase 0 — Repository audit and decisions

Before coding:

- Inspect both repositories and current branch.
- Locate platform database schema and migrations.
- Locate platform staff/authentication/scope middleware.
- Locate permissions registry and role/group/PBAC evaluation.
- Locate file upload/media service.
- Locate audit service.
- Locate public marketing routes and metadata/sitemap implementation.
- Locate existing rich-text editor and shared UI components.
- Confirm whether public site and platform admin share the same Next.js app.
- Confirm current API base path, response envelope, error format, pagination contract, and cache invalidation strategy.

Deliverable: short audit note listing exact files to extend, existing reusable components, and any schema conflicts.

### Phase 1 — Homepage foundation

- Build marketing shell, header, footer, typography, spacing, and responsive container.
- Implement hero and platform overview.
- Implement problem/solution, workflow, use cases, security, feature showcase, FAQ, and final CTA.
- Connect real routes and existing onboarding/contact flows.
- Use approved content and real/demo-safe product visuals.
- Add metadata and performance/accessibility checks.

### Phase 2 — Blog schema and backend foundation

- Add Drizzle schema and migrations.
- Add post/category/tag/author/media relations.
- Add slug history/redirect persistence.
- Add indexes and constraints.
- Add permission keys and audit events.
- Add validation, repository, service, controller, and routes.
- Add unit/integration tests before exposing public routes.

### Phase 3 — Admin CMS

- Build blog list, filters, pagination, and status actions.
- Build editor and rich-text integration.
- Build category and tag management.
- Build media selection/upload integration.
- Build preview.
- Build review/publish/schedule workflows.
- Build slug history UI.
- Add permission-aware navigation/actions.

### Phase 4 — Public blog

- Build blog listing, category, tag, and article pages.
- Implement server-side slug resolution and HTTP redirects.
- Add canonical metadata, Open Graph, JSON-LD, and sitemap integration.
- Add related posts and homepage latest insights.
- Add cache invalidation/revalidation.

### Phase 5 — Hardening and release

- Run unit, integration, E2E, accessibility, and performance tests.
- Test authorization across platform and tenant contexts.
- Test slug redirects with multiple historical slugs.
- Verify no drafts appear in public API, page HTML, sitemap, or caches.
- Review migration rollback/forward strategy.
- Add operational logs and scheduled-job monitoring.
- Deploy behind a feature flag if the existing release process supports it.
- Publish only after editorial content and legal links are approved.

---

## 24. Acceptance criteria

### Homepage

- [x] Homepage has a coherent B2B SaaS visual system and is responsive at mobile, tablet, and desktop widths.
- [x] Header, navigation, CTAs, and footer use real routes.
- [x] Hero clearly explains the product and target audience.
- [x] Product visuals use approved assets or safe demo data.
- [x] Platform modules shown match actual shipped capabilities.
- [x] No fabricated customer logos, statistics, testimonials, certifications, or integrations.
- [x] FAQ content is accurate and accessible.
- [x] Latest insights displays only public published posts.
- [x] Metadata, social previews, accessibility, and performance are checked.

### Blog management

- [x] Platform staff can create, edit, preview, review, publish, schedule, unpublish, archive, and soft-delete according to permissions.
- [x] Category and tag CRUD follows the rules in this document.
- [x] Posts support multiple categories and tags, with one primary category if configured.
- [x] Public routes use stable, lowercase, hyphenated slugs.
- [x] Published slug changes create permanent history records atomically.
- [x] Every historical slug redirects directly to the latest canonical URL.
- [x] Slugs cannot be reused by another post while history exists.
- [x] Draft and scheduled-future posts are never public.
- [x] Public listing, category, tag, detail, homepage, and sitemap use only published content.
- [x] Preview is authenticated and noindex.
- [x] SEO metadata and Article/BlogPosting JSON-LD are accurate.
- [x] Cache invalidation works after content lifecycle changes.

### Security and architecture

- [x] Platform blog data is stored in the central platform database by default.
- [x] Tenant users cannot gain platform blog access through tenant roles/groups.
- [x] All admin mutations enforce backend permissions.
- [x] Rich-text and media inputs are validated and sanitized.
- [x] No `any` or unsafe request-body trust is introduced.
- [x] All schema changes use Drizzle migrations.
- [x] Audit events cover important editorial actions.
- [x] Tests cover redirects, lifecycle, authorization, tenant isolation, and scheduled publishing.

---

## 25. Important implementation decisions — do not skip

1. **Do not build the homepage as an authenticated dashboard.** It is a public marketing page.
2. **Do not put global blog content in tenant databases.** Use the central platform database unless the repository audit proves a different existing content ownership model.
3. **Do not use mutable slugs as primary keys.** Use stable IDs; slugs are public identifiers only.
4. **Do not implement slug history only in frontend routing.** Resolve redirects server-side and return a real permanent HTTP redirect.
5. **Do not create redirect chains.** Every old slug must resolve directly to the current slug.
6. **Do not expose drafts through public APIs, preview caches, sitemap, or homepage queries.**
7. **Do not use categories and tags interchangeably.** Categories are broad editorial classification; tags are flat, specific topics.
8. **Do not allow tenant roles to grant platform permissions.** Keep scope boundaries intact.
9. **Do not add fake marketing proof.** Every public claim must be verified.
10. **Do not start implementation before auditing the current repositories.** Reuse the existing database, permissions, audit, media, routing, and design-system patterns.

## 26. Expected Antigravity output

After implementation, provide:

- Repository audit summary with exact files inspected.
- Architecture and data-flow summary.
- Drizzle schema and migration list.
- API endpoint list with request/response examples.
- Permission matrix and audit event list.
- Frontend routes and component/file list.
- Homepage screenshots at desktop and mobile sizes.
- Blog admin screenshots for list, editor, category management, and slug history.
- Public blog screenshots for listing, category, and article detail.
- Test report with unit/integration/E2E results.
- Known limitations and follow-up tasks.

The implementation is complete only when the acceptance criteria are satisfied and the test evidence is provided.

---

## 27. Final implementation status — 5 December 2026

This is the authoritative implementation report and replaces the earlier incremental status tables. The homepage and blog module are implemented end to end in the paired repositories and verified locally. This records implementation and test evidence; deployment and approval of production editorial/legal content are separate operational steps. Optional capabilities intentionally not enabled are listed in section 27.8. The earlier backend suite failures were resolved by correcting test fixtures; the complete local suite now passes as recorded in section 27.6.

### 27.1 Detailed implementation status

| Area                                | Status                                  | Implemented behavior and evidence                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository integration              | Implemented                             | Reuses Next.js App Router, feature barrels, controlled forms, TanStack Query, the existing cookie BFF, Express validation/auth, primary Drizzle database, platform audit log, S3 and BullMQ. Tenant roles and databases do not own global content.                                                                                                                                                          |
| Homepage layout                     | Implemented                             | Public responsive hero, capability overview, problem/solution, setup workflow, audience use cases, feature showcase, security explanation, plans CTA, FAQs and footer. Existing routes and shipped capabilities are used; fabricated metrics, logos, testimonials, certification and pricing were not added.                                                                                                |
| Header and mobile navigation        | Implemented and browser checked         | Shared marketing header/footer, mobile Sheet navigation with accessible dialog semantics, Escape dismissal and focus behavior. Mobile sign-in visibility corrected. No horizontal overflow at the tested 390px viewport.                                                                                                                                                                                    |
| Latest insights                     | Implemented                             | Homepage fetches up to three published public posts; cards include available cover, author, date, reading time and category context. Empty/unavailable feed hides the section.                                                                                                                                                                                                                              |
| Primary database and migrations     | Applied locally                         | Ten blog tables, relational constraints, indexes, lifecycle checks, optimistic versions and unique slug registries. All ten registered as primary-only so tenant provisioning does not copy blog tables. Migrations 0108, 0109 and 0110 applied to the local database.                                                                                                                                      |
| Post management API                 | Implemented                             | Validated draft creation, paginated listing/detail, versioned editing, duplication, preview, URL history, lifecycle transitions and soft deletion. Stale versions produce 409; client-supplied actor/status/scope fields are rejected.                                                                                                                                                                      |
| CMS list                            | Implemented and browser checked         | Search title/slug/author name; status, author, category, tag and inclusive UTC publication date range; updated/created/published/title sorting; server pagination. Author, categories and publishing/update dates shown. Loading/error/empty and forbidden states included.                                                                                                                                 |
| Post editor                         | Implemented and browser checked         | Dedicated create/edit page with title-generated editable slug, excerpt, controlled rich editor, author, verified cover and alt text, featured flag, multiple categories/tags, SEO/social metadata and robots controls. Manual slug edits are preserved; database uniqueness remains authoritative. Live and scheduled posts require unpublish/cancel before editing.                                        |
| Rich text                           | Implemented and tested                  | Reuses the existing editor. Bounded HTML is sanitized at the backend with explicit tag, attribute, style, URL and local-image allowlists; unsafe executable markup is stripped. Legacy paragraph documents remain supported. Preview and public detail share BlogArticle.                                                                                                                                   |
| Review workflow                     | Implemented                             | Submit for review, approve and request changes with independent review permission, version checks and audit entries. An unresolved in-review post cannot publish/schedule. Editing review content returns it to draft.                                                                                                                                                                                      |
| Publication and deletion            | Implemented and tested                  | Publish now, unpublish, archive, duplicate draft and soft-delete confirmation. Deleted/draft/in-review/archived/future scheduled posts are excluded from all public reads. Soft deleting scheduled posts preserves database timestamp invariants while preventing worker publication.                                                                                                                       |
| Scheduling                          | Implemented and database/queue tested   | Future timestamps require an offset and are stored in UTC; editor uses local date/time converted to UTC. Existing maintenance worker registers an idempotent one-minute schedule, locks due rows, rechecks eligibility and publishes transactionally. Reprocessing is idempotent. Cancel uses the unpublish transition.                                                                                     |
| Categories                          | Implemented and browser checked         | Dedicated full-page create/edit form: name, slug, description, active status, display order, SEO title and meta description. Multiple assignments, paginated management, transactional slug history, active assignment checks and inactivation. Existing inactive assignments are retained. Destructive deletion/reassignment is not exposed.                                                               |
| Tags                                | Implemented and browser checked         | Flat taxonomy with normalized unique names, unique reserved slugs, description, active status, paginated management and multiple assignment. Renamed archives resolve directly to their latest slug.                                                                                                                                                                                                        |
| Authors                             | Implemented and browser checked         | Independent public display name, bio, slug and active status; paginated create/edit/inactivate management and post selection. Private account contact data is never projected publicly.                                                                                                                                                                                                                     |
| Media                               | Implemented and browser checked         | Permission-gated library, presigned S3 upload, required alt text, authoritative byte signature/declared-size verification, PNG/JPEG limits of 5MiB, 8000px per side and 32MP. Confirmation copies into an immutable verified key before use. Cover selection and copied delivery URLs support inline images.                                                                                                |
| Media delivery                      | Implemented and production checked      | Same-origin BFF streams verified image bytes with content type/size checks and nosniff. Anonymous access requires a published post reference; draft preview requires a staff session. No-store prevents stale unpublished images. Production CSP remains intact; browser images are not redirected to local HTTP storage.                                                                                   |
| Public listing                      | Implemented and browser checked         | Server-rendered /blog with search, category navigation, featured labels, cards, bounded query pagination, empty/error states and canonical URLs.                                                                                                                                                                                                                                                            |
| Public archives                     | Implemented and browser checked         | Published-only category/tag archive pages with pagination and true server HTTP 308 historical redirects. Category SEO overrides respected. Tag archives are noindex and excluded from sitemap to avoid thin indexable pages.                                                                                                                                                                                |
| Public article                      | Implemented and browser checked         | Title, excerpt, rich content, cover, author/bio, dates/reading time, categories/tags, URL copy/share actions and automatic related articles. Same-category related posts preferred; latest published fallback excludes the current post.                                                                                                                                                                    |
| Slug integrity                      | Implemented and database/browser tested | Stable UUID identity, reserved current/history slugs, row locks, optimistic versions and atomic updates. Every old published post/category/tag URL resolves directly to the newest canonical URL. Historical post slugs cannot be claimed by another post. Concurrent competing creates have one winner.                                                                                                    |
| Public privacy and authorization    | Implemented and tested                  | Published-only backend projections, tenant-token rejection, unauthenticated 401, missing-permission 403, staff session preview, hidden unauthorized controls and permission-gated direct routes. Browser read-only role cannot create/upload; anonymous staff navigation goes to platform login.                                                                                                            |
| SEO                                 | Implemented and browser checked         | Trusted metadataBase/origin, canonical current URLs, SEO title/description, Open Graph using cover image, robots controls and escaped nonce-bearing BlogPosting JSON-LD. Dynamic sitemap excludes drafts/deleted/noindex posts and historical URLs.                                                                                                                                                         |
| Cache freshness                     | Implemented and lifecycle tested        | Public/backend/media reads use no-store; successful admin mutations invalidate blog-admin query keys. Public visibility and URL resolution change immediately after lifecycle updates. No separate stale public cache requires invalidation.                                                                                                                                                                |
| Audit                               | Implemented                             | Post creation/edit/slug/lifecycle/review/deletion, taxonomy changes, author changes and confirmed media write existing platform audit rows. Editorial post actions include the request ID when available. Bodies and private profile payloads are not logged.                                                                                                                                               |
| Working-tree cleanup and formatting | Completed                               | 412 content-identical files restored to committed bytes/index metadata. Implementation changes committed and pushed to feature/homepage-blog in both repositories. Existing unrelated untracked code-review/pr-review directories preserved. No repository-wide formatting performed. npm run check and both CI workflows exclude formatting at the user's request; manual format scripts remain available. |

### 27.2 Architecture, files and routes

Data flow:

1. Public Next.js Server Components call the blog feature server API through backendFetch. Express public routes return only eligible published projections. Historical resolvers return a canonical slug; Next.js sends HTTP 308 before streaming.
2. Authenticated platform pages use blog-admin API/query factories through the existing CSRF-checked cookie BFF. Backend staff authentication and canonical platform permissions authorize each operation.
3. Repositories transact against the primary database. Content, slug reservations, optimistic version changes and associated editorial audit writes commit together.
4. Uploads use the existing S3 presigned POST flow; server confirmation checks actual bytes and copies verified media. Public/preview media is delivered through the same-origin frontend route.
5. The existing separate worker process registers publish-scheduled-blog every minute and publishes eligible due posts safely under concurrent workers.

Inspected/reused integration points: frontend AGENTS.md, package.json, src/proxy.ts, src/config/routes.ts, src/config/permissions.ts, src/lib/server/{backend,env}.ts, src/lib/api/http.ts, src/app/api/proxy/[...path]/route.ts, src/features/platform/constants.ts and components/platform-permission-gate.tsx, shared FormWrapper/controlled inputs/rich editor and design rules; backend AGENTS.md, src/{app,routes}.ts, src/config/{db,env,redis}.ts, src/middleware/{platform,validate}.ts, src/lib/{responses,s3}.ts, platform permission/audit schemas, tenancy registry and queue workers. The implementation skills used were design-system, scaffold-feature, scaffold-bff-route, verify-platform-and-tenant-flows, run-verification, db-migration, create-module, testing-workflow and create-queue-worker.

| Repository                      | Main implementation files                                                                                                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend marketing              | src/features/marketing/_; src/app/(marketing)/{layout,page}.tsx; src/components/organisms/marketing-header.tsx; src/components/molecules/mobile-navigation/_                                                                                  |
| Frontend public blog            | src/features/blog/{schemas,server,index}.ts and components/_; src/app/(marketing)/blog/_; src/components/organisms/blog-article.tsx; src/app/sitemap.ts; src/app/api/blog/media/[id]/route.ts                                                 |
| Frontend CMS                    | src/features/blog-admin/{api,keys,queries,schemas,slug.utils,taxonomy,media,index}.ts; components/{blog-manager,blog-filters,blog-form-page,editorial-tools,schedule-post,blog-preview,taxonomy-manager,category-form-page,media-manager}.tsx |
| Frontend integration/tests      | src/config/{routes,permissions}.ts; src/features/platform/constants.ts; src/components/molecules/forms/file-input/*; e2e/blog-editorial.e2e.ts; src/features/blog-admin/schemas.test.ts                                                       |
| Backend domain                  | src/modules/blog/blog.{dto,routes,controller,service,repository}.ts; blog-taxonomy.repository.ts; blog-assets.repository.ts                                                                                                                   |
| Backend persistence/integration | src/db/schema/content/{blog,index}.ts; src/db/tenancy/tenant-tables.ts; src/modules/platform/platform.permissions.ts; src/routes.ts; src/lib/s3.ts; src/queues/workers/{index,maintenance.worker}.ts                                          |
| Backend tests                   | test/blog-dto.test.ts; test/blog-media.test.ts; test/integration/blog/blog-local.test.ts; src/scripts/blog-browser-fixture.ts                                                                                                                 |

Public routes: /, /blog, /blog/[slug], /blog/category/[slug], /blog/tag/[slug], /sitemap.xml and /api/blog/media/[id]. Query pagination uses ?page=N; no custom trailing slash behavior is introduced.

Platform routes: /platform/blog, /platform/blog/new, /platform/blog/[postId]/edit, /platform/blog/[postId]/preview, /platform/blog/taxonomy, /platform/blog/taxonomy/categories/new, /platform/blog/taxonomy/categories/[id]/edit and /platform/blog/media. Category/tag/author management share the taxonomy area; per-post URL history is available in editorial tools. Routes are registered centrally in src/config/routes.ts.

Schema: BlogPost, BlogAuthor, BlogCategory, BlogTag, BlogPostCategory, BlogPostTag, BlogPostSlug, BlogCategorySlug, BlogTagSlug and BlogMedia. Slug registries enforce reserved namespace uniqueness and one current slug per entity.

| Migration                          | Local result | Purpose                                                                      |
| ---------------------------------- | ------------ | ---------------------------------------------------------------------------- |
| 0108_misty_justice.sql             | Applied      | Initial posts/authors/taxonomy/relationships and slug registries             |
| 0109_married_roughhouse.sql        | Applied      | Managed media metadata                                                       |
| 0110_blog_permission_catalogue.sql | Applied      | Canonical blog permission catalogue and grants to existing SUPER_ADMIN roles |

### 27.3 Actual API contract

All backend endpoints below use /api/v1 as the base. Success responses use the existing {success,message,data,requestId} envelope. Invalid input returns 400, missing authentication 401, denied permission 403, missing/private content 404 and version/slug conflict 409.

| Method         | Relative endpoint                                                      | Operation                                                                            |
| -------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| GET / POST     | /platform/blog/posts                                                   | Paginated filtered list / create draft                                               |
| GET / PATCH    | /platform/blog/posts/:postId                                           | Read / versioned edit                                                                |
| POST           | /platform/blog/posts/:postId/publish, /unpublish, /archive             | Versioned lifecycle transition; unpublish also cancels scheduling                    |
| POST           | /platform/blog/posts/:postId/schedule                                  | Version plus future offset-bearing scheduledAt                                       |
| POST           | /platform/blog/posts/:postId/submit-review, /approve, /request-changes | Versioned review transitions                                                         |
| POST           | /platform/blog/posts/:postId/delete                                    | Versioned soft delete; explicit action endpoint follows the implemented CMS contract |
| POST           | /platform/blog/posts/:postId/duplicate                                 | Versioned source read; creates an independent draft with a unique slug               |
| GET            | /platform/blog/posts/:postId/preview, /slug-history                    | Staff-only preview data / current and historical URLs                                |
| GET / POST     | /platform/blog/categories, /tags, /authors                             | Paginated management list / create                                                   |
| PATCH          | /platform/blog/categories/:id, /tags/:id, /authors/:id                 | Update or inactivate                                                                 |
| GET            | /platform/blog/media                                                   | Paginated confirmed library                                                          |
| POST           | /platform/blog/media/upload                                            | Create pending media and presigned upload details                                    |
| POST           | /platform/blog/media/:id/confirm                                       | Inspect uploaded bytes and confirm verified image                                    |
| GET            | /platform/blog/media/:id/preview                                       | Authorized short-lived storage delivery                                              |
| GET            | /public/blog/posts, /posts/:slug                                       | Published summary list / article or canonical resolution                             |
| GET            | /public/blog/categories                                                | Active useful public categories                                                      |
| GET            | /public/blog/categories/:slug/posts, /tags/:slug/posts                 | Archive data or canonical archive resolution                                         |
| GET            | /public/blog/sitemap                                                   | Current published indexable post URLs                                                |
| GET            | /public/blog/media/:id                                                 | Only media referenced by published content                                           |
| GET (frontend) | /api/blog/media/:id or ?preview=1                                      | Same-origin image streaming; preview uses the staff cookie                           |

Admin post list query example:

```text
/platform/blog/posts?page=1&limit=20&status=published&search=Product&sortBy=published&sortOrder=desc&publishedFrom=2026-12-01&publishedTo=2026-12-05
```

The date range includes the whole ending UTC day. category/tag use slugs; author uses its stable UUID. Limits are 1–50, page is bounded, search is at most 200 characters. Public status/author/date filters cannot override public visibility.

Draft creation body:

```json
{
  "title": "Product guide",
  "slug": "product-guide",
  "excerpt": "A practical guide.",
  "body": { "html": "<p>Article content.</p>" },
  "categoryIds": [],
  "tagIds": [],
  "robotsIndex": true,
  "robotsFollow": true
}
```

Representative created response (other persisted fields omitted here for readability):

```json
{
  "success": true,
  "message": "Created",
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "title": "Product guide",
    "slug": "product-guide",
    "status": "draft",
    "version": 1
  },
  "requestId": "request-correlation-id"
}
```

Publish body: {"version":1}. Schedule body: {"version":1,"scheduledAt":"2026-12-06T09:00:00+05:30"}. Updates include the current version. Public list data is an array of safe summaries; article resolution data is {"kind":"post","post":{...}} or {"kind":"redirect","slug":"current-slug"}. The public frontend converts the latter into a real HTTP 308 Location response.

### 27.4 Permission and audit matrix

The repository uses colon-separated permission keys, rather than introducing the illustrative dotted names from section 12.

| Canonical permission           | UI/API capability                                         |
| ------------------------------ | --------------------------------------------------------- |
| blog:read                      | CMS list/detail, authenticated preview and URL history    |
| blog:create                    | Create and duplicate drafts (duplication also needs read) |
| blog:update                    | Edit drafts and submit for review                         |
| blog:publish                   | Publish, unpublish/cancel schedule and archive            |
| blog:schedule                  | Schedule publication                                      |
| blog:review                    | Approve or request changes                                |
| blog:delete                    | Soft-delete content                                       |
| blog:manage_taxonomy           | Create/edit/inactivate categories and tags                |
| blog:manage_authors            | Create/edit/inactivate public author profiles             |
| blog:manage_media              | Upload/confirm/manage media                               |
| platform_audit:read (existing) | Inspect existing platform audit history                   |

Author/taxonomy/media option lists also permit the relevant read/create/update permissions needed to compose a post. This does not grant those users management mutations. Tenancy RBAC never grants these platform capabilities. Historical URLs cannot be manually retired/reassigned through the CMS.

Actual audit actions:

- blog.post.created, blog.post.updated, blog.post.slug_changed
- blog.post.published, blog.post.unpublished, blog.post.archived, blog.post.scheduled
- blog.post.submit-review, blog.post.approve, blog.post.request-changes, blog.post.delete
- blog.categories.created/updated, blog.tags.created/updated
- blog.author.created/updated, blog.media.confirmed

Slug changes and their audit writes share the content transaction. Inactivation is a taxonomy/author update event. Scheduling cancellation is an unpublished event. The scheduled publisher emits published with the recorded editorial actor.

### 27.5 Verification evidence and screenshots

Artifacts are copied into docs/verification/homepage-blog in both repositories. Images contain disposable synthetic content; test fixture content and accounts are cleaned after verification.

| Screenshot                                                                   | Evidence                                     |
| ---------------------------------------------------------------------------- | -------------------------------------------- |
| [Homepage desktop](../verification/homepage-blog/homepage-desktop.png)       | Desktop marketing composition                |
| [Homepage mobile](../verification/homepage-blog/homepage-mobile.png)         | 390px responsive header, hero and navigation |
| [CMS list](../verification/homepage-blog/blog-admin-list.png)                | Authenticated management                     |
| [CMS editor](../verification/homepage-blog/blog-admin-editor.png)            | Dedicated draft form and rich content        |
| [Taxonomy management](../verification/homepage-blog/blog-admin-taxonomy.png) | Category management                          |
| [Slug history](../verification/homepage-blog/blog-slug-history.png)          | Current and historical URL records           |
| [Public listing](../verification/homepage-blog/blog-public-list.png)         | Published search result                      |
| [Public category](../verification/homepage-blog/blog-public-category.png)    | Category archive                             |
| [Public article](../verification/homepage-blog/blog-public-article.png)      | Article, author, cover and related content   |
| [Mobile archive](../verification/homepage-blog/blog-mobile.png)              | Responsive public content                    |

The browser flow checks for page JavaScript errors, mobile horizontal overflow, navigation dialog Escape behavior, real image decoding, category metadata and HTTP 308 responses. These are focused accessibility and rendering checks; no formal WCAG conformance claim or field Core Web Vitals certification is made.

Local standalone production observations from the final production browser run: CLS 0, LCP/FCP 312ms, navigation 351.8ms, recorded in blog-performance.json. The development run is saved separately as blog-performance-development.json. These single-machine observations are not production traffic measurements.

### 27.6 Test report

| Check                               | Result                                | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend npm run check              | Passed                                | Strict typecheck, repository ESLint (8 existing non-blocking warnings), 84 Vitest files / 450 tests. No formatting step.                                                                                                                                                                                                                                                                                                               |
| Frontend npm run build              | Passed                                | Next.js 16.4.6 production compilation, TypeScript and route generation including all blog/CMS/media/sitemap routes.                                                                                                                                                                                                                                                                                                                    |
| Backend typecheck and build         | Passed                                | tsc --noEmit and tsup API/worker build.                                                                                                                                                                                                                                                                                                                                                                                                |
| Backend changed-domain lint         | Passed                                | Blog module, DTO tests and local integration test.                                                                                                                                                                                                                                                                                                                                                                                     |
| Drizzle npm run db:check            | Passed                                | Migration metadata consistency; all three module migrations applied locally.                                                                                                                                                                                                                                                                                                                                                           |
| Backend focused unit/registry tests | Passed                                | 15 tests: blog DTO/security 5, image validation 1, primary/tenant registry and database operations 9.                                                                                                                                                                                                                                                                                                                                  |
| Local database/API/queue lifecycle  | Passed                                | Real PostgreSQL transactions, date range boundaries, stale updates, concurrent slug collisions, privacy, editorial transitions, soft-deleting scheduled posts, sitemap exclusions, real BullMQ/Redis publishing and idempotent reprocessing. API checks cover anonymous/missing-permission/tenant-token denial.                                                                                                                        |
| Authenticated Edge browser flow     | Passed                                | Development run: 2 tests in 53.4s; final standalone production run: 2 tests in 28.8s. Includes real staff session, category/tag/author creation, verified S3 upload, title slug suggestion, author/date filters, draft/preview/publish, anonymous search/article/archive, related posts, image decoding, rename redirects and delete 404.                                                                                              |
| Standalone production Edge flow     | Passed                                | Final run: 2 tests in 28.8s against the rebuilt standalone server, including the new filter/slug behavior, production CSP, real media decoding, publication, redirects and read-only gates.                                                                                                                                                                                                                                            |
| Read-only browser authorization     | Passed                                | Mutation controls hidden, direct create page restricted, create/upload API returns 403, clearing the staff cookie redirects to platform login.                                                                                                                                                                                                                                                                                         |
| Full backend repository suite       | Passed locally after CI fixture fixes | Latest complete run: 854 tests, 852 passed, 2 opt-in tests skipped, 0 failures and 0 cancellations. The initial failures came from fixture audit cleanup, absent external geo reference data and a group-role grant actor missing its permissions. Fixes are test-only: authorized transaction-local audit cleanup, isolated geo fixture rows and an explicitly authorized fixture actor. Production security checks remain unchanged. |

CI follow-up: both workflow formatting gates were removed to honor the no-formatting instruction while retaining security, type, lint, test, build and migration checks. The 47 tests in the affected backend fixture suites pass. Current remote checks are attached to [frontend PR #36](https://github.com/sid242/nextjs-frontend/pull/36) and [backend PR #45](https://github.com/sid242/nodejs-backend/pull/45).

Browser authentication uses a disposable real platform staff identity, role grants, persisted session and HttpOnly cookie. It does not mock backend responses. Password entry/MFA enrollment are outside this blog test. The loopback-only non-production fixture helper removes its own staff, roles, posts, slugs, taxonomy, authors, audit records and storage objects.

Reproduce with both local services running (PowerShell):

```powershell
# Frontend repository
npm run check
npm run build
$env:RUN_BLOG_BROWSER_TESTS="1"
$env:FOUNDATION_BROWSER_CHANNEL="msedge"
$env:FOUNDATION_WEB_URL="http://localhost:3001"
npx playwright test e2e/blog-editorial.e2e.ts

# Backend repository
npm run typecheck
npm run build
npm run db:check
npx tsx --env-file=.env --test test/blog-dto.test.ts test/blog-media.test.ts test/database-operations-fleet.test.ts
$env:RUN_BLOG_LOCAL_TESTS="1"
$env:BLOG_QUEUE_TESTS="1"
$env:BLOG_API_URL="http://localhost:3009/api/v1"
npx tsx --env-file=.env --test test/integration/blog/blog-local.test.ts
```

The integration/browser tests create and clean disposable data; run them only against the local database. Stop the normal scheduling worker during the isolated queue test so it cannot compete for due test posts.

### 27.7 Local operation and deployment configuration

Local services restored for review:

- Frontend: http://localhost:3001 ; CMS: http://localhost:3001/platform/blog
- API: http://localhost:3009 ; public blog API: /api/v1/public/blog/posts
- PostgreSQL 5432, Redis 6379, MinIO 9000; existing persisted volumes retained.
- Separate backend worker running for scheduled publication. Start commands are npm run dev in each repository and npm run dev:worker in the backend.

Production must use a dedicated matching non-default BFF_SHARED_SECRET on frontend/backend; no development secret fallback is accepted by the frontend in production. Set PLATFORM_HOST and NEXT_PUBLIC_APP_PROTOCOL for trusted canonical origins. Configure existing S3 endpoint/bucket/signing credentials, storage CORS for direct browser uploads and allowed upload origins in CSP. Keep object storage private; public content delivery uses the verified media route. Run API and worker processes, apply migrations before serving CMS traffic, and grant the canonical blog permissions to the intended staff roles.

### 27.8 Explicit scope decisions and limitations

| Decision                        | Implemented policy                                                                                                                                                                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Categories and primary category | Multiple flat categories and tags. Optional hierarchy, category imagery and primary-category designation are not enabled. Category removal uses inactivation; referenced taxonomy is not destructively deleted.                                          |
| Authors                         | Public independent name/bio/slug profiles, without private contacts. Optional staff linking, avatar editing and author archive pages are not enabled.                                                                                                    |
| Related content                 | Automatic category-based related posts with latest fallback. Optional manual related-post curation is not enabled.                                                                                                                                       |
| Editorial features              | Explicit saves with version conflict protection; review transitions available. Mandatory review before every draft publication, autosave, revision browsing and embedded external content are not enabled. Unresolved review is blocked from publishing. |
| Media                           | Verified PNG/JPEG only. No public SVG, remote tracking images, base64 article storage or destructive media removal endpoint. Responsive variants are not generated by the current pipeline.                                                              |
| SEO                             | Canonical URL is always the trusted internal current slug. Social image uses the verified cover. Thin tag archives remain noindex. No arbitrary canonical override.                                                                                      |
| Marketing content               | Only actual routes/capabilities used. Approved legal/contact/social destinations and customer proof were not supplied and are omitted rather than linking to placeholders. Pricing CTA uses the existing pricing route.                                  |
| Release evidence                | Local module checks and the complete backend test suite passed. PR workflow status is available through the linked CI reports. Formal accessibility audit, production traffic performance and operational release approval are not asserted.             |
