// HTTP API. Platform-neutral: handle({ method, path, query, headers, body })
// returns { status, headers, body }. Used by the Lambda handler and the local
// dev server. Full reference: docs/API.md
import { timingSafeEqual, randomBytes } from "node:crypto";
import { defaultSettings, mergeSettings, withDefaults, ValidationError } from "./lib/settings.js";
import { nextGenerationAt, localParts, reminderTimes } from "./lib/schedule.js";
import { jaiPayload, morningPayload, DELIVERY } from "./services/notifications.js";
import { isDateKey } from "../../frontend/js/lib/verse.js";
import { subscriptionSk, validateSubscription } from "./lib/push.js";
import { listBouquets, publicBouquet, searchBouquets } from "./services/bouquets.js";
import { createJob, getJob } from "./services/jobs.js";
import { MIN_INSPIRATION } from "./services/aesthetic.js";
import { COLOR_FAMILIES } from "./lib/color.js";

const MAX_INSPIRATION = 60;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const json = (status, body) => ({
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

function authorised(config, headers) {
  if (!config.appAccessKey) return true; // local development without a key
  const given = Buffer.from(String(headers["x-app-key"] || ""));
  const expected = Buffer.from(config.appAccessKey);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function parseBody(body) {
  if (body == null || body === "") return {};
  if (typeof body === "object" && !Buffer.isBuffer(body)) return body;
  try {
    return JSON.parse(Buffer.isBuffer(body) ? body.toString("utf8") : body);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

async function getSettings(store) {
  return withDefaults((await store.get("SETTINGS"))?.settings);
}

export function createApp(ctx) {
  const { store, blobs, config } = ctx;
  const routes = [];
  const route = (method, pattern, fn) => {
    const keys = [];
    const re = new RegExp(
      "^" + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$",
    );
    routes.push({ method, re, keys, fn });
  };

  route("GET", "/api/health", async () => json(200, {
    ok: true,
    providers: { text: config.textProvider, image: config.imageProvider },
    push: ctx.push.enabled,
    storage: config.storage,
  }));

  // ---- Settings ----
  route("GET", "/api/settings", async () => json(200, { settings: await getSettings(store) }));
  route("PUT", "/api/settings", async ({ body }) => {
    const next = mergeSettings(await getSettings(store), parseBody(body));
    await store.put({ sk: "SETTINGS", settings: next, updatedAt: new Date().toISOString() });
    return json(200, { settings: next });
  });
  route("GET", "/api/settings/defaults", async () => json(200, { settings: defaultSettings() }));

  // ---- Status of the automatic schedule ----
  route("GET", "/api/status", async () => {
    const settings = await getSettings(store);
    const state = (await store.get("STATE")) || {};
    const notes = (await store.get("NOTIFY")) || state;
    const subs = await store.query("PUSHSUB#");
    const next = nextGenerationAt({ settings, state });
    return json(200, {
      lastGeneratedAt: state.lastGeneratedAt || null,
      nextGenerationAt: next ? next.toISOString() : null,
      generationFailures: state.generationFailures || 0,
      lastGenerationError: state.lastGenerationError || null,
      lastReminderAt: notes.lastReminderAt || null,
      lastMorningDate: notes.lastMorningDate || null,
      reminderTimes: settings.reminders.enabled ? reminderTimes(settings.reminders) : [],
      timezone: settings.timezone,
      pushSubscriptions: subs.length,
      pushConfigured: ctx.push.enabled,
    });
  });

  // ---- Push ----
  route("GET", "/api/push/public-key", async () => {
    if (!ctx.push.publicKey) throw new HttpError(503, "Push notifications are not configured on the server (VAPID keys missing).");
    return json(200, { publicKey: ctx.push.publicKey });
  });
  route("POST", "/api/push/subscribe", async ({ body }) => {
    const { subscription, device } = parseBody(body);
    if (!validateSubscription(subscription)) throw new HttpError(400, "Invalid push subscription.");
    await store.put({
      sk: subscriptionSk(subscription.endpoint),
      subscription: { endpoint: subscription.endpoint, keys: subscription.keys },
      device: String(device || "").slice(0, 120),
      createdAt: new Date().toISOString(),
    });
    return json(201, { ok: true });
  });
  route("POST", "/api/push/unsubscribe", async ({ body }) => {
    const { endpoint } = parseBody(body);
    if (typeof endpoint !== "string") throw new HttpError(400, "endpoint is required.");
    await store.delete(subscriptionSk(endpoint));
    return json(200, { ok: true });
  });
  route("POST", "/api/push/test", async ({ body }) => {
    const { kind, date } = parseBody(body);
    // The real notification text: "morning" sends the given day's sloka (the
    // phone sends its own local date), "jai" the reminder.
    const payload =
      kind === "jai"
        ? jaiPayload()
        : kind === "morning"
          ? morningPayload(isDateKey(date) ? date : localParts(new Date(), (await getSettings(store)).timezone).date)
          : { title: "My Flower World 🌷", body: "Notifications are working.", url: "/#/settings", tag: "test" };
    const res = await ctx.push.notifyAll(payload, DELIVERY.test);
    if (res.skipped) throw new HttpError(503, res.skipped);
    if (!res.subscriptions) throw new HttpError(409, "No device is subscribed yet. Enable notifications first.");
    return json(200, res);
  });

  // ---- Inspiration ----
  route("GET", "/api/inspiration", async () => {
    const items = await store.query("INSPO#");
    return json(200, {
      items: items.reverse().map(({ sk: _s, imageKey: _k, ...rest }) => rest),
      minimum: MIN_INSPIRATION,
      maximum: MAX_INSPIRATION,
    });
  });
  route("POST", "/api/inspiration", async ({ body }) => {
    const { image, contentType, palette, width, height, name } = parseBody(body);
    if (!IMAGE_TYPES[contentType]) throw new HttpError(400, "Only JPEG, PNG or WebP images are supported.");
    if (typeof image !== "string" || !image.length) throw new HttpError(400, "image (base64) is required.");
    const buffer = Buffer.from(image, "base64");
    if (buffer.length < 100) throw new HttpError(400, "That image looks empty or damaged.");
    if (buffer.length > MAX_IMAGE_BYTES) throw new HttpError(413, "Image is too large (max 4 MB after resizing).");
    if (!looksLikeImage(buffer, contentType)) throw new HttpError(400, "That file is not a valid image.");
    const count = (await store.query("INSPO#")).length;
    if (count >= MAX_INSPIRATION) throw new HttpError(409, `You can keep up to ${MAX_INSPIRATION} inspiration images. Remove some first.`);
    const id = Date.now().toString(36).padStart(9, "0") + randomBytes(4).toString("hex");
    const imageKey = `inspiration/${id}.${IMAGE_TYPES[contentType]}`;
    const imageUrl = await blobs.put(imageKey, buffer, contentType);
    const cleanPalette = Array.isArray(palette)
      ? palette.filter((h) => typeof h === "string" && /^#[0-9a-f]{6}$/i.test(h)).slice(0, 8)
      : [];
    const item = {
      sk: `INSPO#${id}`,
      id,
      imageKey,
      imageUrl,
      palette: cleanPalette,
      width: Number(width) || null,
      height: Number(height) || null,
      name: String(name || "").slice(0, 120),
      bytes: buffer.length,
      createdAt: new Date().toISOString(),
    };
    await store.put(item);
    const { sk: _s, imageKey: _k, ...pub } = item;
    return json(201, { item: pub, count: count + 1 });
  });
  route("DELETE", "/api/inspiration/:id", async ({ params }) => {
    const item = await store.get(`INSPO#${params.id}`);
    if (!item) throw new HttpError(404, "Inspiration image not found.");
    await blobs.delete(item.imageKey);
    await store.delete(item.sk);
    return json(200, { ok: true });
  });

  // ---- Aesthetic profile ----
  route("GET", "/api/profile", async () => {
    const rec = await store.get("PROFILE");
    return json(200, { profile: rec ? { ...rec, sk: undefined } : null });
  });
  route("POST", "/api/profile/analyze", async () => {
    const count = (await store.query("INSPO#")).length;
    if (count < MIN_INSPIRATION)
      throw new HttpError(409, `Upload at least ${MIN_INSPIRATION} inspiration images first (you have ${count}).`);
    return json(202, { job: await createJob(ctx, "analyze") });
  });

  // ---- Bouquets ----
  route("GET", "/api/bouquets", async ({ query }) => {
    if (query.color && !COLOR_FAMILIES.includes(query.color)) throw new HttpError(400, "Unknown colour filter.");
    if (query.q && String(query.q).length > 100) throw new HttpError(400, "Search is limited to 100 characters.");
    const all = await listBouquets(store);
    const found = searchBouquets(all, query);
    const limit = Math.min(Math.max(Number(query.limit) || 60, 1), 200);
    const offset = Math.max(Number(query.offset) || 0, 0);
    return json(200, {
      items: found.slice(offset, offset + limit).map(publicBouquet),
      total: found.length,
      colorFamilies: COLOR_FAMILIES,
    });
  });
  route("GET", "/api/bouquets/latest", async () => {
    const [latest] = await listBouquets(store);
    return json(200, { bouquet: latest ? publicBouquet(latest) : null });
  });
  route("POST", "/api/bouquets/generate", async () => json(202, { job: await createJob(ctx, "generate", { trigger: "manual" }) }));
  route("GET", "/api/bouquets/:id", async ({ params }) => {
    const b = await store.get(`BOUQUET#${params.id}`);
    if (!b) throw new HttpError(404, "Bouquet not found.");
    return json(200, { bouquet: publicBouquet(b) });
  });
  route("PATCH", "/api/bouquets/:id", async ({ params, body }) => {
    const b = await store.get(`BOUQUET#${params.id}`);
    if (!b) throw new HttpError(404, "Bouquet not found.");
    const patch = parseBody(body);
    if ("favourite" in patch) {
      if (typeof patch.favourite !== "boolean") throw new HttpError(400, "favourite must be true or false.");
      b.favourite = patch.favourite;
    }
    await store.put(b);
    return json(200, { bouquet: publicBouquet(b) });
  });
  route("DELETE", "/api/bouquets/:id", async ({ params }) => {
    const b = await store.get(`BOUQUET#${params.id}`);
    if (!b) throw new HttpError(404, "Bouquet not found.");
    await blobs.delete(b.imageKey);
    await store.delete(b.sk);
    return json(200, { ok: true });
  });

  // ---- Jobs ----
  route("GET", "/api/jobs/:id", async ({ params }) => {
    const job = await getJob(ctx, params.id);
    if (!job) throw new HttpError(404, "Job not found.");
    return json(200, { job });
  });

  return async function handle(req) {
    const method = req.method.toUpperCase();
    const path = req.path.replace(/\/+$/, "") || "/";
    try {
      if (!path.startsWith("/api/")) throw new HttpError(404, "Not found.");
      if (path !== "/api/health" && !authorised(config, lowerKeys(req.headers || {})))
        throw new HttpError(401, "Access key required. Enter your app access key in Settings.");
      let matchedPath = false;
      for (const r of routes) {
        const m = r.re.exec(path);
        if (!m) continue;
        matchedPath = true;
        if (r.method !== method) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        return await r.fn({ ...req, params, query: req.query || {} });
      }
      throw new HttpError(matchedPath ? 405 : 404, matchedPath ? "Method not allowed." : "Not found.");
    } catch (err) {
      if (err instanceof HttpError || err instanceof ValidationError) return json(err.status, { error: err.message });
      console.error("Unhandled API error", err);
      return json(500, { error: "Something went wrong on the server. Please try again." });
    }
  };
}

function lowerKeys(h) {
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
}

function looksLikeImage(buf, type) {
  if (type === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8;
  if (type === "image/png") return buf.slice(1, 4).toString() === "PNG";
  if (type === "image/webp") return buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP";
  return false;
}
