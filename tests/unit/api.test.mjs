// End-to-end API flow against local storage and the offline providers.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createContext } from "../../backend/src/context.js";
import { createApp } from "../../backend/src/app.js";
import { createPush } from "../../backend/src/lib/push.js";
import { createMockText } from "../../backend/src/providers/text-mock.js";
import { createMockImage } from "../../backend/src/providers/image-mock.js";
import { ProviderError } from "../../backend/src/providers/errors.js";
import { runJob } from "../../backend/src/services/jobs.js";
import { runTick } from "../../backend/src/services/tick.js";
import { verseForDate } from "../../frontend/js/lib/verse.js";
import gita from "../../backend/src/data/gita-verses.js";

// A minimal valid PNG header followed by padding is enough for the server's checks.
const fakePng = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, n)]).toString("base64");
const PALETTES = [["#f4d3d9", "#fbf6ee", "#a9b9a0"], ["#e8a7b5", "#c9b8dd", "#fbf6ee"], ["#f2c3a7", "#a9b9a0", "#f4d3d9"]];

async function setup({ accessKey = "", providers, sent } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "mfw-test-"));
  const config = {
    storage: "local", dataDir, mediaBaseUrl: "/media", appAccessKey: accessKey,
    textProvider: "mock", imageProvider: "mock", referenceImagesPerGeneration: 0,
    vapidPublicKey: "BPUBLIC", vapidPrivateKey: "", vapidSubject: "https://example.com",
  };
  let ctx;
  const sender = async (sub, payload, options) => {
    if (sub.endpoint.includes("gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    if (sub.endpoint.includes("crash")) throw Object.assign(new Error("network down"), { statusCode: 503 });
    sent?.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), options });
  };
  ctx = await createContext({
    config,
    providers: providers || { text: createMockText(), image: createMockImage() },
    dispatch: async (job) => runJob(ctx, job.id), // run jobs inline in tests
  });
  ctx.push = createPush(config, ctx.store, { sender });
  const app = createApp(ctx);
  const call = async (method, p, body, headers = {}) => {
    const [pathname, qs] = p.split("?");
    const res = await app({
      method, path: pathname, query: Object.fromEntries(new URLSearchParams(qs || "")),
      headers: { "x-app-key": accessKey, ...headers }, body: body === undefined ? "" : JSON.stringify(body),
    });
    return { status: res.status, body: JSON.parse(res.body) };
  };
  return { ctx, call, cleanup: () => rm(dataDir, { recursive: true, force: true }) };
}

test("access key is required when configured", async () => {
  const { call, cleanup } = await setup({ accessKey: "secret-key-123456789" });
  try {
    assert.equal((await call("GET", "/api/health", undefined, { "x-app-key": "" })).status, 200);
    assert.equal((await call("GET", "/api/settings", undefined, { "x-app-key": "wrong" })).status, 401);
    assert.equal((await call("GET", "/api/settings")).status, 200);
  } finally {
    await cleanup();
  }
});

test("settings: save, validate, persist", async () => {
  const { call, cleanup } = await setup();
  try {
    const ok = await call("PUT", "/api/settings", { generation: { enabled: true, intervalHours: 12 }, mantra: { text: "Om\n Shanti" } });
    assert.equal(ok.status, 200);
    const bad = await call("PUT", "/api/settings", { generation: { intervalHours: 7 } });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /6, 12 or 24/);
    const got = await call("GET", "/api/settings");
    assert.equal(got.body.settings.generation.intervalHours, 12);
    assert.equal(got.body.settings.mantra.text, "Om\n Shanti");
    assert.equal((await call("GET", "/api/nope")).status, 404);
    assert.equal((await call("DELETE", "/api/settings")).status, 405);
  } finally {
    await cleanup();
  }
});

test("inspiration -> aesthetic -> bouquets: full flow", async () => {
  const { call, cleanup } = await setup();
  try {
    // Validation
    assert.equal((await call("POST", "/api/inspiration", { image: "aGVsbG8=", contentType: "image/gif" })).status, 400);
    assert.equal((await call("POST", "/api/inspiration", { image: Buffer.alloc(300).toString("base64"), contentType: "image/png" })).status, 400);
    assert.equal((await call("POST", "/api/profile/analyze")).status, 409); // < 10 images

    for (let i = 0; i < 10; i++) {
      const r = await call("POST", "/api/inspiration", { image: fakePng(i), contentType: "image/png", palette: PALETTES[i % 3], name: `pin-${i}.png` });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const list = await call("GET", "/api/inspiration");
    assert.equal(list.body.items.length, 10);
    assert.ok(!("imageKey" in list.body.items[0]));

    const analyze = await call("POST", "/api/profile/analyze");
    assert.equal(analyze.status, 202);
    const job = await call("GET", `/api/jobs/${analyze.body.job.id}`);
    assert.equal(job.body.job.status, "done");
    const profile = await call("GET", "/api/profile");
    assert.ok(profile.body.profile.profile.flowers.length >= 4);
    assert.ok(profile.body.profile.profile.palette.length >= 3);

    // Generate several bouquets; names must be unique.
    const ids = [];
    for (let i = 0; i < 4; i++) {
      const g = await call("POST", "/api/bouquets/generate");
      assert.equal(g.status, 202);
      const j = await call("GET", `/api/jobs/${g.body.job.id}`);
      assert.equal(j.body.job.status, "done", j.body.job.error);
      ids.push(j.body.job.result.bouquetId);
    }
    const all = await call("GET", "/api/bouquets");
    assert.equal(all.body.total, 4);
    const b = all.body.items[0];
    for (const key of ["id", "name", "flowers", "description", "palette", "createdAt", "imageUrl"]) assert.ok(b[key], key);
    assert.equal(new Set(all.body.items.map((x) => x.name)).size, 4);
    assert.equal(all.body.items[0].id, ids[3]); // newest first

    // Favourite + filters + search
    assert.equal((await call("PATCH", `/api/bouquets/${ids[0]}`, { favourite: "yes" })).status, 400);
    assert.equal((await call("PATCH", `/api/bouquets/${ids[0]}`, { favourite: true })).body.bouquet.favourite, true);
    const favs = await call("GET", "/api/bouquets?favourite=true");
    assert.deepEqual(favs.body.items.map((x) => x.id), [ids[0]]);
    const word = b.flowers[0].split(" ").pop();
    const found = await call("GET", `/api/bouquets?q=${encodeURIComponent(word)}`);
    assert.ok(found.body.items.some((x) => x.id === b.id));
    assert.equal((await call("GET", "/api/bouquets?q=zzzzqqq")).body.total, 0);
    const fam = b.colorFamilies[0];
    assert.ok((await call("GET", `/api/bouquets?color=${fam}`)).body.items.some((x) => x.id === b.id));
    assert.equal((await call("GET", "/api/bouquets?color=chartreuse")).status, 400);
    assert.equal((await call("GET", "/api/bouquets?sort=oldest")).body.items[0].id, ids[0]);
    assert.equal((await call("GET", "/api/bouquets/latest")).body.bouquet.id, ids[3]);

    // Delete
    assert.equal((await call("DELETE", `/api/bouquets/${ids[1]}`)).status, 200);
    assert.equal((await call("GET", `/api/bouquets/${ids[1]}`)).status, 404);
    assert.equal((await call("DELETE", `/api/inspiration/${list.body.items[0].id}`)).status, 200);
    assert.equal((await call("GET", "/api/inspiration")).body.items.length, 9);
  } finally {
    await cleanup();
  }
});

test("bouquet image is a valid SVG stored in media", async () => {
  const { ctx, call, cleanup } = await setup();
  try {
    const g = await call("POST", "/api/bouquets/generate");
    const { bouquet } = (await call("GET", `/api/jobs/${g.body.job.id}`)).body.job.result;
    const blob = await ctx.blobs.get(bouquet.imageUrl.replace("/media/", ""));
    assert.equal(blob.contentType, "image/svg+xml");
    const svg = blob.body.toString();
    assert.match(svg, /^<\?xml[\s\S]*<svg[\s\S]*<\/svg>$/);
    assert.ok(!svg.includes("NaN") && !svg.includes("undefined"));
  } finally {
    await cleanup();
  }
});

test("push: subscribe, test notification, expired subscriptions removed", async () => {
  const sent = [];
  const { call, cleanup } = await setup({ sent });
  try {
    assert.equal((await call("POST", "/api/push/test", {})).status, 409); // nobody subscribed
    assert.equal((await call("POST", "/api/push/subscribe", { subscription: { endpoint: "http://insecure" } })).status, 400);
    const sub = (endpoint) => ({ subscription: { endpoint, keys: { p256dh: "k", auth: "a" } } });
    assert.equal((await call("POST", "/api/push/subscribe", sub("https://push.example/ok"))).status, 201);
    assert.equal((await call("POST", "/api/push/subscribe", sub("https://push.example/gone"))).status, 201);
    const r = await call("POST", "/api/push/test", { kind: "jai" });
    assert.equal(r.status, 200);
    assert.equal(r.body.sent, 1);
    assert.equal(sent[0].payload.title, "Jai Shree Ram");
    assert.equal(sent[0].payload.url, "/#/jai");
    assert.equal((await call("GET", "/api/status")).body.pushSubscriptions, 1);
  } finally {
    await cleanup();
  }
});

test("scheduler tick: reminders, auto generation with notification, failure backoff", async () => {
  const sent = [];
  let fail = false;
  const mockImage = createMockImage();
  const flakyImage = {
    name: "flaky",
    generate: async (args) => {
      if (fail) throw new ProviderError("Image service unavailable; will retry.");
      return mockImage.generate(args);
    },
  };
  const { ctx, call, cleanup } = await setup({ sent, providers: { text: createMockText(), image: flakyImage } });
  try {
    await call("POST", "/api/push/subscribe", { subscription: { endpoint: "https://push.example/ok", keys: { p256dh: "k", auth: "a" } } });
    await call("PUT", "/api/settings", {
      timezone: "UTC",
      reminders: { enabled: true, intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" },
      generation: { enabled: true, intervalHours: 6 },
    });
    const t0 = new Date("2027-03-01T11:00:00Z"); // the 11:00 reminder time
    const done = await runTick(ctx, t0);
    assert.ok(done.some((d) => d.reminder));
    assert.ok(done.some((d) => d.generated));
    assert.deepEqual(sent.map((s) => s.payload.title), ["Jai Shree Ram", "A new bouquet is ready 💐"]);

    // 2 hours later: nothing due.
    assert.deepEqual(await runTick(ctx, new Date("2027-03-01T13:00:00Z")), []);

    // Quiet hours (23:00): no reminder even though 4h passed... generation still runs after 6h? not yet (13h since).
    fail = true;
    const late = await runTick(ctx, new Date("2027-03-01T23:00:00Z"));
    assert.ok(!late.some((d) => d.reminder));
    assert.ok(late.some((d) => d.generationError));
    const status = (await call("GET", "/api/status")).body;
    assert.equal(status.generationFailures, 1);
    assert.ok(Date.parse(status.nextGenerationAt) > Date.parse("2027-03-01T23:00:00Z"));

    // Retry after the backoff succeeds and clears the error.
    fail = false;
    const retry = await runTick(ctx, new Date("2027-03-01T23:20:00Z"));
    assert.ok(retry.some((d) => d.generated));
    const after = (await call("GET", "/api/status")).body;
    assert.equal(after.generationFailures, 0);
    assert.equal(after.lastGenerationError, null);

    // Pause stops generation.
    await call("PUT", "/api/settings", { generation: { paused: true } });
    const paused = await runTick(ctx, new Date("2027-03-03T12:00:00Z"));
    assert.ok(!paused.some((d) => d.generated));
    assert.ok(paused.some((d) => d.reminder));
  } finally {
    await cleanup();
  }
});

test("morning sloka notification: that day's verse, opens that day's sloka", async () => {
  const sent = [];
  const { ctx, call, cleanup } = await setup({ sent });
  try {
    await call("POST", "/api/push/subscribe", { subscription: { endpoint: "https://push.example/ok", keys: { p256dh: "k", auth: "a" } } });
    await call("PUT", "/api/settings", { timezone: "America/Toronto", morning: { enabled: true, time: "06:45" } });
    // 06:45 EST on 2027-01-10 = 11:45 UTC. Ticks every 5 minutes for the whole day.
    for (let t = Date.parse("2027-01-10T05:00:00Z"); t < Date.parse("2027-01-11T05:00:00Z"); t += 5 * 60_000) await runTick(ctx, new Date(t));
    assert.equal(sent.length, 1, "exactly one morning notification");
    const { payload, options } = sent[0];
    const verse = verseForDate(gita.verses, "2027-01-10");
    assert.equal(payload.url, "/#/sloka/2027-01-10");
    assert.equal(payload.tag, "sloka-2027-01-10");
    assert.match(payload.title, /^🌸 Today's sloka · \p{Lu}/u);
    assert.ok(payload.body.startsWith(verse.sanskrit.split("\n")[0]), "body starts with the Sanskrit");
    assert.match(payload.body, new RegExp(`Gita ${verse.chapter}\\.${verse.verse}$`));
    assert.ok(payload.body.length < 260);
    assert.equal(options.urgency, "high");
    assert.equal(options.topic, "morning-sloka");
    // The test button sends the same notification for the phone's date.
    const r = await call("POST", "/api/push/test", { kind: "morning", date: "2027-01-10" });
    assert.equal(r.status, 200);
    assert.deepEqual(sent[1].payload, payload);
  } finally {
    await cleanup();
  }
});

test("a notification is never sent twice, even if a run fails halfway and is retried", async () => {
  const sent = [];
  const { ctx, call, cleanup } = await setup({ sent });
  try {
    await call("POST", "/api/push/subscribe", { subscription: { endpoint: "https://push.example/ok", keys: { p256dh: "k", auth: "a" } } });
    await call("PUT", "/api/settings", {
      timezone: "UTC",
      reminders: { enabled: true, intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" },
      morning: { enabled: true, time: "07:00" },
    });
    const now = new Date("2027-05-02T07:02:00Z");
    const realNotify = ctx.push.notifyAll;
    ctx.push.notifyAll = async () => { throw new Error("function crashed mid-send"); };
    await assert.rejects(runTick(ctx, now));
    ctx.push.notifyAll = realNotify;
    // The retry (Netlify retries failed background functions) sends nothing again.
    const again = await runTick(ctx, now);
    assert.ok(!again.some((d) => d.reminder), "reminder already claimed");
    // Next reminder time: sent once, even with extra runs in the same window.
    for (const t of ["11:01", "11:06", "11:31", "12:20"]) await runTick(ctx, new Date(`2027-05-02T${t}:00Z`));
    const keys = sent.filter((x) => x.payload.tag?.startsWith("jai-")).map((x) => x.payload.tag);
    assert.deepEqual(keys, ["jai-2027-05-02 11:00"]);
    // Jai Shree Ram says exactly that.
    const jai = sent.find((x) => x.payload.tag?.startsWith("jai-")).payload;
    assert.equal(jai.title, "Jai Shree Ram");
    assert.equal(jai.body, "");
  } finally {
    await cleanup();
  }
});

test("a slow bouquet run never overlaps with another, and never erases notification records", async () => {
  const sent = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const mockImage = createMockImage();
  const slowImage = { name: "slow", generate: async (args) => { await gate; return mockImage.generate(args); } };
  const { ctx, call, cleanup } = await setup({ sent, providers: { text: createMockText(), image: slowImage } });
  try {
    await call("POST", "/api/push/subscribe", { subscription: { endpoint: "https://push.example/ok", keys: { p256dh: "k", auth: "a" } } });
    await call("PUT", "/api/settings", {
      timezone: "UTC",
      reminders: { enabled: true, intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" },
      generation: { enabled: true, intervalHours: 6 },
      notifyOnBouquet: false,
    });
    const first = runTick(ctx, new Date("2027-05-02T10:58:00Z")); // starts a slow bouquet
    await new Promise((r) => setTimeout(r, 50));
    const second = await runTick(ctx, new Date("2027-05-02T11:03:00Z")); // sends the 11:00 reminder meanwhile
    assert.ok(!second.some((d) => d.generated), "no second bouquet while one is running");
    assert.ok(second.some((d) => d.reminder));
    release();
    assert.ok((await first).some((d) => d.generated));
    assert.equal((await call("GET", "/api/bouquets")).body.total, 1);
    // The slow run saved its state at the end; the reminder record survived.
    await runTick(ctx, new Date("2027-05-02T11:08:00Z"));
    assert.equal(sent.filter((x) => x.payload.title === "Jai Shree Ram").length, 1);
  } finally {
    await cleanup();
  }
});

test("manual generation failure is reported on the job", async () => {
  const broken = { name: "broken", generate: async () => { throw new ProviderError("OpenAI rejected the API key.", { retryable: false }); } };
  const { call, cleanup } = await setup({ providers: { text: createMockText(), image: broken } });
  try {
    const g = await call("POST", "/api/bouquets/generate");
    const j = (await call("GET", `/api/jobs/${g.body.job.id}`)).body.job;
    assert.equal(j.status, "error");
    assert.match(j.error, /API key/);
    assert.equal(j.retryable, false);
    assert.equal((await call("GET", "/api/jobs/not-a-job")).status, 404);
  } finally {
    await cleanup();
  }
});
