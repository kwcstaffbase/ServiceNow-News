# ServiceNow Employee Center widget — integration contract

This plugin is the **Staffbase-side half** of "News Central for ServiceNow"
([spec](https://mitarbeiterapp.atlassian.net/wiki/spaces/SI/pages/6015483983)).
It exposes a single token-gated read endpoint that a **ServiceNow scoped app**
(the Employee Center widget) calls to render published Staffbase News live.

**No sync.** Articles stay in Staffbase. ServiceNow fetches and displays them on
each render. Views, likes, and comments are handled in Staffbase (via the side-
panel iframe that opens `item.link`), exactly as the reference article describes.

```
ServiceNow Employee Center page
  └─ News Central widget (ServiceNow scoped app)
        │  GET /api/public/news   (Bearer <widgetToken>)
        ▼
  This plugin (Staffbase-hosted)
        │  GET /api/channels , /api/channels/{id}/posts   (Basic <apiToken>)
        ▼
  Staffbase Platform API
```

## Endpoint

```
GET {PLUGIN_BASE_URL}/api/public/news
```

`{PLUGIN_BASE_URL}` is this plugin's deployed origin (shown in the Admin View),
e.g. `https://news-central-servicenow.plugins.staffbase.com`. Not the Staffbase
instance URL and not the ServiceNow URL.

### Authentication

The widget presents a per-instance shared secret minted in the plugin Admin View:

```
Authorization: Bearer <widgetToken>
```

`X-Widget-Token: <widgetToken>` is accepted as an alternative. Store the token in
ServiceNow's **Connection & Credential alias** — never hard-code it in the widget.
The plugin stores only a SHA-256 hash for lookup plus an AES-encrypted copy for
one-time reveal; regenerating the token in the Admin View invalidates the old one.

### Query parameters

| Param      | Required | Description |
|------------|----------|-------------|
| `channels` | no | Comma-separated Staffbase channel IDs. Intersected with the admin allowlist. Omit to use the configured allowlist (or all channels if none configured). |
| `limit`    | no | Max articles, 1–50. Defaults to the admin-configured count, else 10. |
| `locale`   | no | Preferred content locale, e.g. `en_US`. Falls back to the first available locale on each post. |

### Response `200`

```json
{
  "items": [
    {
      "id": "abc123",
      "channelId": "5f...",
      "title": "Q3 all-hands recap",
      "teaser": "Highlights from Thursday's session…",
      "imageUrl": "https://…/image.jpg",
      "publishedAt": "2026-07-20T09:00:00.000Z",
      "link": "https://company.staffbase.com/content/news/article/abc123",
      "likeCount": 12,
      "commentCount": 3
    }
  ]
}
```

| Field | Type | Notes |
|-------|------|-------|
| `id` | string | Staffbase post ID |
| `channelId` | string \| null | Source channel |
| `title` | string | Localized, falls back to `(untitled)` |
| `teaser` | string \| null | Localized teaser/summary |
| `imageUrl` | string \| null | Teaser image |
| `publishedAt` | string \| null | ISO-8601; list is sorted newest-first |
| `link` | string \| null | Deep link for the EC side-panel iframe |
| `likeCount` / `commentCount` | number \| null | Best-effort from post stats |

Responses carry `Cache-Control: public, max-age=60` to keep the widget snappy
without hammering the Platform API.

### Errors

| Status | Meaning |
|--------|---------|
| `401`  | Missing, malformed, or unknown widget token |

## Example

```bash
curl -s "https://news-central-servicenow.plugins.staffbase.com/api/public/news?limit=5&locale=en_US" \
  -H "Authorization: Bearer nc_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

## ServiceNow side (scoped app) — build notes

Not built by this repo. Outline for the ServiceNow developer:

1. **Credential** — store the widget token in a Connection & Credential alias.
2. **Data fetch** — a script include using `sn_ws.RESTMessageV2` calls
   `GET {PLUGIN_BASE_URL}/api/public/news`, passing the token from the alias and
   the page-editor's chosen `channels` / `limit`.
3. **Widget** — a UI Builder component (or Service Portal widget) that renders the
   returned `items` in the page-editor-selected view (carousel / list / tiles /
   grid) and honours the article's use cases (title, "See all", article count).
4. **Side panel** — open `item.link` in an iframe so likes/comments/views are
   handled natively in Staffbase (no sync back).

## Endpoints this plugin depends on (VERIFY per instance)

The Staffbase Platform API paths are centralized in
[`server/src/lib/news-api.ts`](../../server/src/lib/news-api.ts):

- `GET /api/channels`
- `GET /api/channels/{channelId}/posts`

Confirm these paths, the localized content field names (`title` / `teaser` /
`image`), and where like/comment counts live against your instance, and adjust
`news-api.ts` if they differ. The normalizers read the common shapes defensively.
