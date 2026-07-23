/**
 * News Central for ServiceNow — public read endpoint.
 *
 * This is the ONLY endpoint the ServiceNow Employee Center widget calls. It is
 * not behind Staffbase SSO (the caller is a ServiceNow scoped app, not a
 * logged-in Staffbase user), so it is authenticated by a per-instance widget
 * shared secret and returns only published, non-sensitive news fields.
 *
 * Contract (see docs/reference/servicenow-widget-contract.md):
 *   GET /api/public/news?channels=<id,id>&limit=<n>&locale=<xx_YY>
 *   Authorization: Bearer <widgetToken>       (or  X-Widget-Token: <widgetToken>)
 *   → 200 { items: NewsItem[] }
 *   → 401 when the token is missing/unknown
 *
 * CORS is open for GET so the ServiceNow-hosted widget can call it from the
 * customer's ServiceNow origin.
 */

import { isNotNull } from "drizzle-orm";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { db } from "../db/client.ts";
import { settings } from "../db/schema.ts";
import { createLogger } from "../lib/logger.ts";
import { fetchNews } from "../lib/news-api.ts";
import { hashWidgetToken, safeHashEqual } from "../lib/widget-token.ts";
import { applyAllowlist } from "./news.ts";

export const newsPublicRoute = new Hono();

const publicNewsLogger = createLogger("news-public");

newsPublicRoute.use(
  "/*",
  cors({ origin: "*", allowMethods: ["GET"], allowHeaders: ["Authorization", "X-Widget-Token"] })
);

function extractWidgetToken(
  authHeader: string | undefined,
  xHeader: string | undefined
): string | null {
  if (xHeader) return xHeader;
  if (authHeader?.startsWith("Bearer ")) return authHeader.slice("Bearer ".length).trim();
  return null;
}

// GET /api/public/news — token-gated published-news feed for the ServiceNow widget.
newsPublicRoute.get("/", async (c) => {
  const token = extractWidgetToken(c.req.header("Authorization"), c.req.header("X-Widget-Token"));
  if (!token) return c.json({ error: "Missing widget token" }, 401);

  const incomingHash = hashWidgetToken(token);

  // Resolve the instance by matching the token hash. The index makes this O(1);
  // safeHashEqual guards against timing side channels on the final compare.
  const rows = await db
    .select({
      instanceId: settings.instanceId,
      widgetTokenHash: settings.widgetTokenHash,
      newsChannels: settings.newsChannels,
      newsDefaults: settings.newsDefaults,
    })
    .from(settings)
    .where(isNotNull(settings.widgetTokenHash));

  const match = rows.find(
    (r) => r.widgetTokenHash && safeHashEqual(r.widgetTokenHash, incomingHash)
  );
  if (!match) {
    publicNewsLogger.warn("news-public: unknown widget token.");
    return c.json({ error: "Unauthorized" }, 401);
  }

  const defaults = (match.newsDefaults as { count?: number } | null) ?? {};
  const limit = Number(c.req.query("limit") ?? defaults.count ?? 10);
  const locale = c.req.query("locale") ?? undefined;
  const requested =
    c.req
      .query("channels")
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ?? [];
  const allowlist = (match.newsChannels as string[] | null) ?? [];
  const channelIds = applyAllowlist(requested, allowlist);

  const items = await fetchNews(match.instanceId, { channelIds, limit, locale });
  // Short cache so the EC widget stays snappy without hammering the platform API.
  c.header("Cache-Control", "public, max-age=60");
  return c.json({ items });
});
