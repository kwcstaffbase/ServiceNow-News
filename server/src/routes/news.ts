/**
 * News Central for ServiceNow — admin/editor API.
 *
 * Editor-only endpoints used by the plugin Admin View to configure which
 * channels feed the ServiceNow Employee Center widget, set display defaults,
 * mint the widget shared-secret, and preview the resulting feed.
 *
 * The unauthenticated read endpoint the ServiceNow widget actually calls lives
 * in routes/news-public.ts.
 */

import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.ts";
import { settings } from "../db/schema.ts";
import { buildUserName, logChange } from "../lib/changelog.ts";
import { encrypt } from "../lib/crypto.ts";
import { fetchNews, listChannels } from "../lib/news-api.ts";
import { invalidateInstanceSettingsCache } from "../lib/user-cache.ts";
import { hashWidgetToken } from "../lib/widget-token.ts";
import { requireEditor, ssoMiddleware } from "../middleware/sso.ts";
import type { AppEnv } from "../types/hono.ts";

export const newsRoute = new Hono<AppEnv>();

newsRoute.use(ssoMiddleware);

const VIEW_VALUES = ["carousel", "list", "tiles", "grid"] as const;

const defaultsSchema = z.object({
  view: z.enum(VIEW_VALUES).default("list"),
  count: z.coerce.number().int().min(1).max(50).default(10),
  showTitle: z.boolean().default(true),
});

const configSchema = z.object({
  channels: z.array(z.string().min(1)).max(200).optional(),
  defaults: defaultsSchema.optional(),
});

// GET /api/news/channels — list channels the API token can see (for the picker).
newsRoute.get("/channels", requireEditor, async (c) => {
  const { instanceId } = c.var.scopedDb;
  const channels = await listChannels(instanceId);
  return c.json({ channels });
});

// GET /api/news/config — current channel allowlist + display defaults.
newsRoute.get("/config", requireEditor, async (c) => {
  const { where } = c.var.scopedDb;
  const [row] = await db.select().from(settings).where(where.settings).limit(1);
  return c.json({
    channels: (row?.newsChannels as string[] | null) ?? [],
    defaults: (row?.newsDefaults as unknown) ?? { view: "list", count: 10, showTitle: true },
    hasWidgetToken: Boolean(row?.widgetTokenHash),
  });
});

// PUT /api/news/config — save channel allowlist + display defaults.
newsRoute.put("/config", requireEditor, async (c) => {
  const { instanceId, where } = c.var.scopedDb;
  const parsed = configSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "Invalid config" }, 400);

  const [existing] = await db.select().from(settings).where(where.settings).limit(1);
  const now = new Date();
  const newChannels = parsed.data.channels ?? (existing?.newsChannels as string[] | null) ?? [];
  const newDefaults = parsed.data.defaults ?? (existing?.newsDefaults as unknown) ?? null;

  await db
    .insert(settings)
    .values({ instanceId, newsChannels: newChannels, newsDefaults: newDefaults, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.instanceId,
      set: { newsChannels: newChannels, newsDefaults: newDefaults, updatedAt: now },
    });

  const { userId, firstName, lastName, userName } = c.var.user;
  void logChange({
    instanceId,
    userId,
    userName: buildUserName(userId, firstName, lastName, userName),
    action: "settings_updated",
    entityType: "settings",
    summary: "Updated News Central config (channels/defaults)",
    payload: { channelCount: newChannels.length },
  });

  return c.json({ channels: newChannels, defaults: newDefaults });
});

// POST /api/news/widget-token — (re)generate the ServiceNow widget shared secret.
// Returns the plaintext ONCE; only the encrypted value + hash are stored.
newsRoute.post("/widget-token", requireEditor, async (c) => {
  const { instanceId } = c.var.scopedDb;
  const plaintext = `nc_${randomBytes(24).toString("base64url")}`;
  const now = new Date();

  await db
    .insert(settings)
    .values({
      instanceId,
      widgetToken: encrypt(plaintext),
      widgetTokenHash: hashWidgetToken(plaintext),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: settings.instanceId,
      set: {
        widgetToken: encrypt(plaintext),
        widgetTokenHash: hashWidgetToken(plaintext),
        updatedAt: now,
      },
    });

  invalidateInstanceSettingsCache(instanceId);

  const { userId, firstName, lastName, userName } = c.var.user;
  void logChange({
    instanceId,
    userId,
    userName: buildUserName(userId, firstName, lastName, userName),
    action: "settings_updated",
    entityType: "settings",
    summary: "Regenerated ServiceNow widget token",
    gdprRelevant: true,
  });

  return c.json({ widgetToken: plaintext });
});

// DELETE /api/news/widget-token — revoke the shared secret.
newsRoute.delete("/widget-token", requireEditor, async (c) => {
  const { instanceId } = c.var.scopedDb;
  await db
    .update(settings)
    .set({ widgetToken: null, widgetTokenHash: null, updatedAt: new Date() })
    .where(eq(settings.instanceId, instanceId));
  invalidateInstanceSettingsCache(instanceId);
  return c.json({ ok: true });
});

// GET /api/news/preview — editor-side preview of the feed the widget will get.
newsRoute.get("/preview", requireEditor, async (c) => {
  const { instanceId, where } = c.var.scopedDb;
  const limit = Number(c.req.query("limit") ?? "10");
  const locale = c.req.query("locale") ?? c.var.user.locale ?? undefined;

  const [row] = await db.select().from(settings).where(where.settings).limit(1);
  const allowlist = (row?.newsChannels as string[] | null) ?? [];
  const requested =
    c.req
      .query("channels")
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ?? [];
  const channelIds = applyAllowlist(requested, allowlist);

  const items = await fetchNews(instanceId, { channelIds, limit, locale });
  return c.json({ items });
});

/**
 * Intersect requested channels with the configured allowlist.
 * - allowlist empty → any requested channels pass (or all, if none requested)
 * - allowlist set → only requested channels that are on the allowlist; if none
 *   requested, the full allowlist is used.
 */
export function applyAllowlist(requested: string[], allowlist: string[]): string[] {
  if (allowlist.length === 0) return requested;
  if (requested.length === 0) return allowlist;
  const allowed = new Set(allowlist);
  return requested.filter((id) => allowed.has(id));
}
