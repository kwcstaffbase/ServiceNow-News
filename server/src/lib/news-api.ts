/**
 * News Central for ServiceNow — Staffbase news client.
 *
 * Thin, normalizing wrapper over the Staffbase Platform API used to feed the
 * ServiceNow Employee Center widget. This is the READ side of the "News
 * Central" pattern from
 * https://mitarbeiterapp.atlassian.net/wiki/spaces/SI/pages/6015483983 —
 * articles stay in Staffbase; ServiceNow renders them live. There is no sync.
 *
 * Endpoint assumptions (centralized here so they are trivial to correct):
 *   - GET /api/channels                      → list news channels
 *   - GET /api/channels/{channelId}/posts    → published posts in a channel
 *   Both are called with the per-instance Basic auth token via staffbaseFetch().
 *
 * VERIFY against your instance: the exact posts path, the localized content
 * field names (title/teaser/image), and where like/comment counts live. The
 * normalizers below read the common shapes defensively and fall back to null.
 */

import { createLogger } from "./logger.ts";
import { getInstanceSettings, staffbaseFetch } from "./staffbase-api.ts";

const newsLogger = createLogger("news-api");

/** Normalized DTO returned to the ServiceNow Employee Center widget. */
export type NewsItem = {
  id: string;
  channelId: string | null;
  title: string;
  teaser: string | null;
  imageUrl: string | null;
  /** ISO-8601 publish timestamp, or null if unavailable. */
  publishedAt: string | null;
  /** Deep link back into the Staffbase article (for the EC side panel iframe). */
  link: string | null;
  likeCount: number | null;
  commentCount: number | null;
};

export type NewsChannel = {
  id: string;
  title: string;
};

type FetchNewsOptions = {
  /** Channel IDs to include. Empty/undefined → all channels the token can see. */
  channelIds?: string[];
  /** Max items returned across all channels, after date-sorting. Default 10. */
  limit?: number;
  /** Preferred content locale, e.g. "en_US". Falls back to the first available. */
  locale?: string;
};

// ── Localized-content helpers ──────────────────────────────────────────────
// Staffbase posts carry a `contents` map keyed by locale. We pick the requested
// locale, then any locale, so a widget always renders something.
function pickLocalized<T extends Record<string, unknown>>(
  contents: Record<string, T> | undefined,
  locale: string | undefined
): T | undefined {
  if (!contents) return undefined;
  if (locale && contents[locale]) return contents[locale];
  const first = Object.values(contents)[0];
  return first;
}

function firstString(...vals: unknown[]): string | null {
  for (const v of vals) if (typeof v === "string" && v.length > 0) return v;
  return null;
}

function toCount(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (
    v &&
    typeof v === "object" &&
    "count" in v &&
    typeof (v as { count: unknown }).count === "number"
  ) {
    return (v as { count: number }).count;
  }
  return null;
}

function normalizePost(raw: any, instanceUrl: string, locale?: string): NewsItem | null {
  if (!raw || typeof raw !== "object") return null;
  const id = firstString(raw.id, raw._id);
  if (!id) return null;

  const localized = pickLocalized(raw.contents, locale) ?? {};
  const title = firstString(localized.title, raw.title, "(untitled)") ?? "(untitled)";
  const teaser = firstString(localized.teaser, localized.summary, raw.teaser);
  const imageUrl = firstString(
    localized.image?.url,
    raw.image?.url,
    raw.teaserImage?.url,
    localized.teaserImage?.url
  );
  const publishedAt = firstString(raw.published, raw.publishedAt, raw.publicationDate);
  const channelId = firstString(raw.channelID, raw.channelId, raw.channel?.id);

  // Deep link for the EC side-panel iframe. Prefer an explicit share link; else
  // construct the canonical /content/news/article/{id} path.
  const link =
    firstString(raw.shareUrl, raw.url) ??
    (id ? `${instanceUrl}/content/news/article/${encodeURIComponent(id)}` : null);

  return {
    id,
    channelId,
    title,
    teaser,
    imageUrl,
    publishedAt,
    link,
    likeCount: toCount(raw.likes ?? raw.likeCount ?? raw.stats?.likes),
    commentCount: toCount(raw.comments ?? raw.commentCount ?? raw.stats?.comments),
  };
}

function unwrapList(json: any): any[] {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.items)) return json.items;
  return [];
}

/** List channels available to the configured token (for the admin picker). */
export async function listChannels(instanceId: string): Promise<NewsChannel[]> {
  const { staffbaseUrl, apiToken } = await getInstanceSettings(instanceId);
  if (!staffbaseUrl || !apiToken) {
    newsLogger.warn("listChannels: missing staffbaseUrl or apiToken.", { instanceId });
    return [];
  }
  const res = await staffbaseFetch("/api/channels", staffbaseUrl, apiToken);
  if (!res.ok) {
    newsLogger.warn("listChannels: upstream error.", {
      instanceId,
      "http.response.status_code": res.status,
    });
    return [];
  }
  const json = await res.json().catch(() => null);
  return unwrapList(json).map((c: any) => ({
    id: firstString(c.id, c._id) ?? "",
    title:
      firstString(
        pickLocalized(c.contents, undefined)?.title,
        c.title,
        c.name,
        "(unnamed channel)"
      ) ?? "(unnamed channel)",
  }));
}

/**
 * Fetch published news across the requested channels, normalized and
 * date-sorted (newest first), capped at `limit`.
 */
export async function fetchNews(
  instanceId: string,
  opts: FetchNewsOptions = {}
): Promise<NewsItem[]> {
  const { staffbaseUrl, apiToken } = await getInstanceSettings(instanceId);
  if (!staffbaseUrl || !apiToken) {
    newsLogger.warn("fetchNews: missing staffbaseUrl or apiToken.", { instanceId });
    return [];
  }

  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);

  // If no channels specified, discover them first (allowlist is applied by the caller).
  let channelIds = opts.channelIds?.filter(Boolean) ?? [];
  if (channelIds.length === 0) {
    channelIds = (await listChannels(instanceId)).map((c) => c.id).filter(Boolean);
  }

  const perChannel = Math.max(Math.ceil(limit / Math.max(channelIds.length, 1)) + 2, 5);

  const results = await Promise.allSettled(
    channelIds.map(async (channelId) => {
      const path = `/api/channels/${encodeURIComponent(channelId)}/posts?limit=${perChannel}`;
      const res = await staffbaseFetch(path, staffbaseUrl, apiToken);
      if (!res.ok) {
        newsLogger.warn("fetchNews: channel fetch failed.", {
          instanceId,
          channelId,
          "http.response.status_code": res.status,
        });
        return [] as NewsItem[];
      }
      const json = await res.json().catch(() => null);
      return unwrapList(json)
        .map((p) => normalizePost(p, staffbaseUrl, opts.locale))
        .filter((n): n is NewsItem => n !== null);
    })
  );

  const all = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));

  all.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });

  return all.slice(0, limit);
}
