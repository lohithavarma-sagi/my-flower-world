# API reference

Base URL: same origin as the app, under `/api` (`http://127.0.0.1:5173/api` locally, `https://<your-cloudfront-domain>/api` on AWS).

**Authentication.** When `APP_ACCESS_KEY` is configured, every endpoint except `/api/health` requires the header `x-app-key: <APP_ACCESS_KEY>`. A missing or wrong key returns `401`.

**Errors.** Errors are JSON, `{ "error": "Human-readable message" }`, with status `400` (validation), `401`, `404`, `405`, `409` (conflict or precondition), `413` (too large), `503` (feature not configured) or `500`.

**Jobs.** Slow operations return `202 { job }`. Poll `GET /api/jobs/:id` until `status` is `done` or `error`.

---

## Health and status

### `GET /api/health`
No key needed. Returns `{ ok, providers: { text, image }, push, storage }`.

### `GET /api/status`
The automatic schedule's state.
```json
{ "lastGeneratedAt": "2026-12-13T13:18:00.000Z", "nextGenerationAt": "...", "generationFailures": 0,
  "lastGenerationError": null, "lastReminderAt": "...", "pushSubscriptions": 1, "pushConfigured": true }
```

## Settings

### `GET /api/settings` → `{ settings }`
### `PUT /api/settings` → `{ settings }`
Partial updates are merged. Any invalid field rejects the whole request with `400`.

| Field | Type / rule |
|---|---|
| `timezone` | IANA zone, e.g. `America/Toronto` (the app sets it automatically) |
| `reminders.enabled` | boolean |
| `reminders.intervalHours` | integer 1–12 (default 4) |
| `reminders.quietStart`, `quietEnd` | `"HH:MM"` (24 h). Wraps midnight. Equal values turn quiet hours off |
| `morning.enabled`, `morning.time` | boolean, `"HH:MM"`: daily "your sloka" notification |
| `generation.enabled`, `generation.paused` | boolean |
| `generation.intervalHours` | `6`, `12` or `24` |
| `notifyOnBouquet` | boolean |
| `mantra.text` | string, up to 600 characters, stored exactly as written |
| `mantra.font` | `cormorant`, `playfair` (serif) · `caveat`, `homemade` (handwritten) · `greatvibes`, `dancing` (script) · `jost`, `inter` (minimalist) |
| `mantra.size` | 16–80 (px) |
| `mantra.color` | `#rrggbb` |
| `mantra.align` | `left`, `center`, `right` |
| `mantra.lineHeight` | 1–2.6 |
| `mantra.letterSpacing` | −0.05 to 0.4 (em) |

### `GET /api/settings/defaults` → `{ settings }`

## Push notifications

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/api/push/public-key` | | `{ publicKey }` (VAPID). `503` if not configured |
| POST | `/api/push/subscribe` | `{ subscription: PushSubscriptionJSON, device? }` | `201`. Endpoint must be `https://` |
| POST | `/api/push/unsubscribe` | `{ endpoint }` | `200` |
| POST | `/api/push/test` | `{ kind?: "jai" }` | `{ sent, failed, subscriptions }`. `409` if no device is subscribed |

Push payloads are `{ title, body, url, tag }`. The service worker opens `url` when the notification is tapped, e.g. `/#/jai` or `/#/collection/<id>`. Subscriptions the push service reports as expired (404/410) are removed.

## Inspiration images

| Method | Path | Notes |
|---|---|---|
| GET | `/api/inspiration` | `{ items: [{ id, imageUrl, palette[], width, height, name, bytes, createdAt }], minimum: 10, maximum: 60 }` |
| POST | `/api/inspiration` | `{ image: base64, contentType: "image/jpeg"\|"image/png"\|"image/webp", palette?: ["#rrggbb"], width?, height?, name? }`. The app resizes to ≤1024 px first. Max 4 MB. File contents are checked. `409` above 60 images |
| DELETE | `/api/inspiration/:id` | Removes the image and its file |

## Aesthetic profile

| Method | Path | Notes |
|---|---|---|
| GET | `/api/profile` | `{ profile: null \| { profile, imageCount, analyzedAt, provider } }` |
| POST | `/api/profile/analyze` | `202 { job }`. `409` with fewer than 10 images. Analyses the newest 20 |

`profile` = `{ summary, flowers[], combinations[][], palette[{hex,name}], shapes[], wrapping[], foliage[], textures[], mood[] }`.

## Bouquets

| Method | Path | Notes |
|---|---|---|
| GET | `/api/bouquets` | Query: `q` (search name, flowers, description, colour names, wrapping), `favourite=true`, `color=<family>`, `sort=newest\|oldest`, `limit` (≤200), `offset`. Returns `{ items, total, colorFamilies }` |
| GET | `/api/bouquets/latest` | `{ bouquet \| null }` |
| GET | `/api/bouquets/:id` | `{ bouquet }` |
| POST | `/api/bouquets/generate` | `202 { job }`. If a generation is already running, returns that job instead of starting another |
| PATCH | `/api/bouquets/:id` | `{ favourite: boolean }` |
| DELETE | `/api/bouquets/:id` | Deletes the record and image |

Bouquet:
```json
{ "id": "0mxm5p63da8848ad6", "name": "Velvet Promise", "flowers": ["garden roses", "sweet peas"],
  "description": "...", "palette": [{ "hex": "#f4d3d9", "name": "Blush" }], "colorFamilies": ["blush"],
  "shape": "...", "wrapping": "...", "foliage": ["..."], "imageUrl": "/media/bouquets/....png",
  "contentType": "image/png", "favourite": false, "trigger": "manual|auto", "createdAt": "ISO-8601",
  "providers": { "text": "anthropic", "image": "openai" }, "basedOnDefaultProfile": false }
```
Colour families: `white, blush, pink, red, peach, yellow, green, blue, lavender, purple, neutral`.

## Jobs

### `GET /api/jobs/:id`
`{ job: { id, type: "generate"|"analyze", status: "pending"|"running"|"done"|"error", result?, error?, retryable?, createdAt, updatedAt } }`.
For `generate`, `result = { bouquetId, bouquet }`. Jobs expire after 7 days.

## Scheduler (not HTTP)

The worker Lambda receives `{ "type": "tick" }` every 15 minutes from EventBridge Scheduler, and `{ "type": "job", "jobId" }` from the API. Each tick:
1. sends the **Jai Shree Ram** reminder if enabled, outside quiet hours, and N hours have passed;
2. sends the **morning sloka** notification once per local day, within 3 hours after the chosen time;
3. **generates a bouquet** if automatic generation is on, not paused, and due. On failure it retries with backoff (15 min, 30 min, 1 h, 2 h … up to 6 h). Errors that retrying can't fix, like an invalid API key, wait a full interval and show in Settings.
