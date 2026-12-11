-- Strip S3/MinIO endpoint + bucket prefixes from stored avatar and branding URLs,
-- keeping only the relative object key (e.g. avatars/... or tenants/.../branding/...).

UPDATE "PlatformStaff"
SET "avatarUrl" = substring("avatarUrl" from '(avatars/[^?#]+)')
WHERE "avatarUrl" ~ '^https?://.*/avatars/';

UPDATE "User"
SET "avatarUrl" = substring("avatarUrl" from '(avatars/[^?#]+)')
WHERE "avatarUrl" ~ '^https?://.*/avatars/';

UPDATE "TenantBranding"
SET
  "logoUrl" = CASE
    WHEN "logoUrl" ~ '^https?://.*/tenants/[^/]+/branding/' THEN substring("logoUrl" from '(tenants/[^/]+/branding/[^?#]+)')
    ELSE "logoUrl"
  END,
  "logoDarkUrl" = CASE
    WHEN "logoDarkUrl" ~ '^https?://.*/tenants/[^/]+/branding/' THEN substring("logoDarkUrl" from '(tenants/[^/]+/branding/[^?#]+)')
    ELSE "logoDarkUrl"
  END,
  "faviconUrl" = CASE
    WHEN "faviconUrl" ~ '^https?://.*/tenants/[^/]+/branding/' THEN substring("faviconUrl" from '(tenants/[^/]+/branding/[^?#]+)')
    ELSE "faviconUrl"
  END,
  "authCoverUrl" = CASE
    WHEN "authCoverUrl" ~ '^https?://.*/tenants/[^/]+/branding/' THEN substring("authCoverUrl" from '(tenants/[^/]+/branding/[^?#]+)')
    ELSE "authCoverUrl"
  END
WHERE
  "logoUrl" ~ '^https?://.*/tenants/[^/]+/branding/'
  OR "logoDarkUrl" ~ '^https?://.*/tenants/[^/]+/branding/'
  OR "faviconUrl" ~ '^https?://.*/tenants/[^/]+/branding/'
  OR "authCoverUrl" ~ '^https?://.*/tenants/[^/]+/branding/';
