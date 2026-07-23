-- News Central for ServiceNow — extend the per-instance settings row with the
-- config the ServiceNow Employee Center widget needs.
--
--   widget_token       AES-encrypted shared secret (reveal for admins)
--   widget_token_hash  SHA-256 hex of the plaintext token — indexed for O(1)
--                      instance lookup on the unauthenticated public read route
--   news_channels      jsonb string[] allowlist (null/empty → all channels)
--   news_defaults      jsonb { view, count, showTitle } display fallback
--
-- Hand-authored to mirror `drizzle-kit generate` output. If you regenerate the
-- schema, re-run `cd server && bun drizzle-kit generate` and drop this file if a
-- newer numbered migration supersedes it.
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "widget_token" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "widget_token_hash" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "news_channels" jsonb;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "news_defaults" jsonb;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "settings_widget_token_hash_idx" ON "settings" ("widget_token_hash");

-- Rollback (forward-only framework; run manually if reverting):
--   DROP INDEX IF EXISTS "settings_widget_token_hash_idx";
--   ALTER TABLE "settings" DROP COLUMN IF EXISTS "news_defaults";
--   ALTER TABLE "settings" DROP COLUMN IF EXISTS "news_channels";
--   ALTER TABLE "settings" DROP COLUMN IF EXISTS "widget_token_hash";
--   ALTER TABLE "settings" DROP COLUMN IF EXISTS "widget_token";
