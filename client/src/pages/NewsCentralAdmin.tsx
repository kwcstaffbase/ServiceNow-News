import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/index.ts";
import { useAuth } from "../context/AuthContext.tsx";

/**
 * News Central for ServiceNow — Admin View.
 *
 * Editor-only. Lets an admin pick which Staffbase channels feed the ServiceNow
 * Employee Center widget, set display defaults, mint the widget shared secret,
 * and preview the resulting feed.
 *
 * Kept deliberately dependency-light (plain fetch via the shared `api` wrapper +
 * Tailwind) so it is easy to read and adapt. Swap in the Staffbase Design System
 * components (Table/Field/Select/Button) to match the rest of the template UI.
 * UI strings are inline English — externalize to client/src/locales/* before GA.
 */

type WidgetView = "carousel" | "list" | "tiles" | "grid";
type Defaults = { view: WidgetView; count: number; showTitle: boolean };
type Channel = { id: string; title: string };
type NewsItem = {
  id: string;
  title: string;
  teaser: string | null;
  imageUrl: string | null;
  publishedAt: string | null;
  link: string | null;
  likeCount: number | null;
  commentCount: number | null;
};

const VIEWS: WidgetView[] = ["carousel", "list", "tiles", "grid"];

export default function NewsCentralAdmin() {
  const { isEditor } = useAuth();

  const [hasApiToken, setHasApiToken] = useState<boolean | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [defaults, setDefaults] = useState<Defaults>({ view: "list", count: 10, showTitle: true });
  const [hasWidgetToken, setHasWidgetToken] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [preview, setPreview] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const publicEndpoint = `${window.location.origin}/api/public/news`;

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, config, channelList] = await Promise.all([
        api.get<{ hasApiToken: boolean }>("/api/settings"),
        api.get<{ channels: string[]; defaults: Defaults; hasWidgetToken: boolean }>(
          "/api/news/config"
        ),
        api.get<{ channels: Channel[] }>("/api/news/channels"),
      ]);
      setHasApiToken(settings.data.hasApiToken);
      setSelected(new Set(config.data.channels ?? []));
      if (config.data.defaults) setDefaults(config.data.defaults);
      setHasWidgetToken(config.data.hasWidgetToken);
      setChannels(channelList.data.channels ?? []);
    } catch {
      setError("Failed to load configuration. Is the Staffbase API token set in Settings?");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const saveConfig = useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      await api.put("/api/news/config", { channels: [...selected], defaults });
    } catch {
      setError("Failed to save configuration.");
    } finally {
      setSaving(false);
    }
  }, [selected, defaults]);

  const generateToken = useCallback(async () => {
    setError(null);
    try {
      const res = await api.post<{ widgetToken: string }>("/api/news/widget-token");
      setRevealedToken(res.data.widgetToken);
      setHasWidgetToken(true);
    } catch {
      setError("Failed to generate widget token.");
    }
  }, []);

  const revokeToken = useCallback(async () => {
    setError(null);
    try {
      await api.delete("/api/news/widget-token");
      setRevealedToken(null);
      setHasWidgetToken(false);
    } catch {
      setError("Failed to revoke widget token.");
    }
  }, []);

  const runPreview = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(defaults.count) });
      if (selected.size > 0) params.set("channels", [...selected].join(","));
      const res = await api.get<{ items: NewsItem[] }>(`/api/news/preview?${params.toString()}`);
      setPreview(res.data.items ?? []);
    } catch {
      setError("Preview failed.");
    }
  }, [selected, defaults.count]);

  const toggleChannel = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const selectedSummary = useMemo(
    () => (selected.size === 0 ? "All channels" : `${selected.size} selected`),
    [selected]
  );

  if (!isEditor) {
    return <div className="p-6 text-sm text-red-600">Editor access required.</div>;
  }
  if (loading) {
    return <div className="p-6 text-sm text-gray-500">Loading…</div>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6" data-testid="news-central-admin">
      <header>
        <h1 className="text-xl font-semibold">News Central for ServiceNow</h1>
        <p className="text-sm text-gray-500">
          Configure which Staffbase News feeds the ServiceNow Employee Center widget.
        </p>
      </header>

      {error && <div className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {hasApiToken === false && (
        <div className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          No Staffbase API token is configured for this instance. Set it in the plugin Settings
          dialog first — the read API needs it to fetch News.
        </div>
      )}

      {/* Channels */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-600">
          Channels ({selectedSummary})
        </h2>
        <p className="text-xs text-gray-500">
          Leave all unchecked to allow every channel the API token can see.
        </p>
        <div className="grid max-h-64 grid-cols-1 gap-1 overflow-auto rounded border p-2 sm:grid-cols-2">
          {channels.length === 0 && <div className="text-sm text-gray-400">No channels found.</div>}
          {channels.map((ch) => (
            <label key={ch.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.has(ch.id)}
                onChange={() => toggleChannel(ch.id)}
              />
              <span className="truncate">{ch.title}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Display defaults */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-600">
          Display defaults
        </h2>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            View
            <select
              className="rounded border px-2 py-1"
              value={defaults.view}
              onChange={(e) => setDefaults((d) => ({ ...d, view: e.target.value as WidgetView }))}
            >
              {VIEWS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            Articles
            <input
              type="number"
              min={1}
              max={50}
              className="w-20 rounded border px-2 py-1"
              value={defaults.count}
              onChange={(e) =>
                setDefaults((d) => ({
                  ...d,
                  count: Math.max(1, Math.min(50, Number(e.target.value))),
                }))
              }
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={defaults.showTitle}
              onChange={(e) => setDefaults((d) => ({ ...d, showTitle: e.target.checked }))}
            />
            Show widget title & “See all”
          </label>
        </div>
        <button
          type="button"
          className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          disabled={saving}
          onClick={saveConfig}
        >
          {saving ? "Saving…" : "Save configuration"}
        </button>
      </section>

      {/* Widget token */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-600">
          ServiceNow widget token
        </h2>
        <p className="text-xs text-gray-500">
          The ServiceNow scoped app presents this as a bearer token when calling{" "}
          <code>{publicEndpoint}</code>. Shown once on generation — store it in ServiceNow’s
          credential store.
        </p>
        {revealedToken && (
          <div className="break-all rounded bg-gray-900 p-3 font-mono text-xs text-green-300">
            {revealedToken}
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white"
            onClick={generateToken}
          >
            {hasWidgetToken ? "Regenerate token" : "Generate token"}
          </button>
          {hasWidgetToken && (
            <button
              type="button"
              className="rounded border px-3 py-1.5 text-sm font-medium text-red-600"
              onClick={revokeToken}
            >
              Revoke
            </button>
          )}
        </div>
      </section>

      {/* Preview */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-600">Preview</h2>
          <button type="button" className="text-sm text-blue-600 underline" onClick={runPreview}>
            Refresh preview
          </button>
        </div>
        <ul className="space-y-2">
          {preview.length === 0 && (
            <li className="text-sm text-gray-400">No preview yet — click “Refresh preview”.</li>
          )}
          {preview.map((item) => (
            <li key={item.id} className="rounded border p-3">
              <div className="text-sm font-medium">{item.title}</div>
              {item.teaser && (
                <div className="line-clamp-2 text-xs text-gray-500">{item.teaser}</div>
              )}
              <div className="mt-1 text-[11px] text-gray-400">
                {item.publishedAt ? new Date(item.publishedAt).toLocaleString() : "—"} · ♥{" "}
                {item.likeCount ?? 0} · 💬 {item.commentCount ?? 0}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
