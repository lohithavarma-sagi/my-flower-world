// End-to-end user journeys. Runs on desktop Chrome and iPhone 14 (WebKit).
// Both projects share one server, so tests tolerate data left by earlier ones.
import { test, expect } from "@playwright/test";

const tap = async (locator) => locator.click();

async function noHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page should not scroll sideways").toBeLessThanOrEqual(1);
}

test("home: sloka -> bouquet -> finish", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".verse-card");
  await expect(card).toBeVisible();
  await expect(card.locator(".sanskrit")).toHaveText(/[ऀ-ॿ]/);
  await expect(card.locator(".translit")).toHaveText(/[a-zāīūṛṃḥśṣṇṭḍñ]/i);
  await expect(card.locator(".meaning")).not.toBeEmpty();
  await expect(card.locator(".verse-ref")).toHaveText(/Chapter \d+, Verse \d+/);
  const verseRef = await card.locator(".verse-ref").textContent();
  await noHorizontalOverflow(page);

  // Same verse after reopening the app the same day.
  await page.reload();
  await expect(page.locator(".verse-ref")).toHaveText(verseRef);

  // Tap anywhere -> bouquet stage.
  await tap(page.locator(".home"));
  await expect(page.locator(".home")).toHaveClass(/stage-bouquet/);
  const create = page.getByRole("button", { name: "Create a bouquet" });
  if (await create.isVisible().catch(() => false)) {
    await create.click();
  }
  await expect(page.locator(".bouquet-hero img")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".bouquet-caption .script-title")).not.toBeEmpty();
  await expect(page.locator(".bouquet-caption .swatches span").first()).toBeVisible();
  await noHorizontalOverflow(page);

  // Finish.
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Have a beautiful day" })).toBeVisible();
  await page.getByRole("button", { name: "See the sloka again" }).click();
  await expect(page.locator(".verse-ref")).toHaveText(verseRef);
});

test("jai shree ram -> hare krishna -> returns to previous screen", async ({ page }) => {
  await page.goto("/#/mantra");
  await expect(page.getByRole("heading", { name: "Words to return to" })).toBeVisible();
  await page.goto("/#/jai");
  const text = page.locator(".jai-text");
  await expect(text).toHaveText("Jai Shree Ram");
  await expect(page.locator("#tabbar")).toBeHidden();
  await page.locator(".jai").click();
  await expect(text).toHaveText("Hare Krishna");
  await page.waitForTimeout(700);
  await page.locator(".jai").click();
  await expect(page).toHaveURL(/#\/mantra$/);
  await expect(page.getByRole("heading", { name: "Words to return to" })).toBeVisible();
});

test("notification tap while app is open opens the Jai screen and returns", async ({ page }) => {
  await page.goto("/#/collection");
  await expect(page.getByRole("heading", { name: "My bouquets" })).toBeVisible();
  // Simulates the service worker's message after a notification tap.
  await page.evaluate(() => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "navigate", url: "/#/jai" } }));
  });
  await expect(page.locator(".jai-text")).toHaveText("Jai Shree Ram");
  await page.locator(".jai").click();
  await page.waitForTimeout(700);
  await page.locator(".jai").click();
  await expect(page).toHaveURL(/#\/collection$/);
});

test("mantra: exact text and styles are saved", async ({ page }) => {
  await page.goto("/#/mantra");
  const mantra = "ॐ नमः शिवाय\n   I am calm, I am kind 🌸";
  await page.locator("textarea[name=text]").fill(mantra);
  await page.locator("select[name=font]").selectOption("greatvibes");
  await page.locator("input[name=size]").fill("44");
  await page.locator(".swatch-btn[data-color='#d9cdea']").click();
  await page.locator(".segmented label", { hasText: "Right" }).click();
  await page.locator("input[name=lineHeight]").fill("2");
  await page.getByRole("button", { name: "Save mantra" }).click();
  await expect(page.locator(".save-state")).toHaveText("Saved ✓");

  await page.evaluate(() => localStorage.clear()); // prove it comes back from the server
  await page.reload();
  const preview = page.locator(".mantra-text");
  await expect(preview).toHaveText(mantra, { useInnerText: true });
  await expect(page.locator("textarea[name=text]")).toHaveValue(mantra);
  const style = await preview.evaluate((el) => ({ font: el.style.fontFamily, size: el.style.fontSize, align: el.style.textAlign, color: getComputedStyle(el).color, lh: el.style.lineHeight }));
  expect(style.font).toContain("Great Vibes");
  expect(style.size).toBe("44px");
  expect(style.align).toBe("right");
  expect(style.lh).toBe("2");
  expect(style.color).toBe("rgb(217, 205, 234)");
  await noHorizontalOverflow(page);
});

test("inspiration: upload 10 images, learn aesthetic, remove one", async ({ page }) => {
  await page.goto("/#/inspiration");
  await expect(page.getByRole("heading", { name: "My floral taste" })).toBeVisible();
  const before = await page.locator(".inspo-item").count();
  const files = Array.from({ length: 10 }, (_, i) => `test-results/fixtures/pin-${i}.png`);
  await page.locator("input[type=file]").setInputFiles(files);
  await expect(page.locator(".inspo-item")).toHaveCount(before + 10, { timeout: 30_000 });
  await expect(page.locator(".count-label")).toHaveText(/ready to learn/);

  const learn = page.getByRole("button", { name: /learn my aesthetic/i });
  await expect(learn).toBeEnabled();
  await learn.click();
  await expect(page.locator(".profile-card .swatches.large span").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".profile-card dt", { hasText: "Flowers" })).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.locator(".inspo-item .remove").first().click();
  await expect(page.locator(".inspo-item")).toHaveCount(before + 9);
  await noHorizontalOverflow(page);
});

test("collection: generate, favourite, filter, search, download", async ({ page }, testInfo) => {
  await page.goto("/#/collection");
  await page.getByRole("button", { name: /New bouquet/ }).click();
  const dialog = page.locator("dialog.detail");
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const name = (await dialog.locator(".script-title").textContent()).trim();
  await expect(dialog.locator(".chip").first()).toBeVisible();
  await expect(dialog).toContainText("Created");

  await dialog.getByRole("button", { name: "♡ Favourite" }).click();
  await expect(dialog.getByRole("button", { name: "♥ Favourited" })).toBeVisible();

  if (testInfo.project.name === "desktop-chrome") {
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Save image" }).click();
    const d = await download;
    expect(d.suggestedFilename()).toMatch(/\.png$/);
  }
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "♥ Favourites" }).click();
  await expect(page.locator(".bouquet-card", { hasText: name })).toBeVisible();
  await expect(page.locator(".bouquet-card .fav-btn.on").first()).toBeVisible();
  await page.getByRole("button", { name: "♥ Favourites" }).click();

  await page.getByRole("searchbox").fill(name);
  await expect(page.locator(".bouquet-card", { hasText: name })).toBeVisible();
  await page.getByRole("searchbox").fill("zzqqxxnothing");
  await expect(page.getByText("No bouquets match")).toBeVisible();
  await page.getByRole("searchbox").fill("");

  const chip = page.locator(".color-chip").first();
  await chip.click();
  await expect(chip).toHaveClass(/active/);
  await noHorizontalOverflow(page);
});

test("deep link to a bouquet opens its details", async ({ page, request }) => {
  const { items } = await (await request.get("/api/bouquets")).json();
  test.skip(!items.length, "needs a bouquet");
  await page.goto(`/#/collection/${items[0].id}`);
  await expect(page.locator("dialog.detail .script-title")).toHaveText(items[0].name);
});

test("settings: automatic generation, frequency, pause/resume", async ({ page }) => {
  await page.goto("/#/settings");
  const form = page.locator(".gen-form");
  await expect(form).toBeVisible();
  const toggle = form.locator("input[name=enabled]");
  if (!(await toggle.isChecked())) {
    await form.locator(".switch-row").first().click();
    await expect(page.locator(".gen-form .gen-state")).toHaveText("Active");
  }
  await page.locator(".gen-form .segmented label", { hasText: "12 hours" }).click();
  await expect(page.locator(".gen-form input[value='12']")).toBeChecked();
  await page.locator(".gen-form").getByRole("button", { name: "Pause" }).click();
  await expect(page.locator(".gen-form .gen-state")).toHaveText("Paused");
  await page.locator(".gen-form").getByRole("button", { name: "Resume" }).click();
  await expect(page.locator(".gen-form .gen-state")).toHaveText("Active");
  await page.reload();
  await expect(page.locator(".gen-form input[value='12']")).toBeChecked();
  await noHorizontalOverflow(page);
});

test("notifications page: morning time, Jai Shree Ram schedule and quiet hours persist", async ({ page, request }) => {
  await page.goto("/#/reminders");
  const morning = page.locator("form.morning-form");
  await morning.locator("input[name=time]").fill("06:40");
  await morning.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast").last()).toContainText(/Morning sloka|turned off/);

  const jai = page.locator("form.jai-form");
  await jai.locator("select[name=intervalHours]").selectOption("3");
  await jai.locator("input[name=quietStart]").fill("21:30");
  await jai.locator("input[name=quietEnd]").fill("06:45");
  await expect(jai.locator(".times-preview")).toContainText(/Each day at/);
  await jai.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast").last()).toBeVisible();
  await page.reload();
  await expect(page.locator("form.morning-form input[name=time]")).toHaveValue("06:40");
  await expect(page.locator("select[name=intervalHours]")).toHaveValue("3");
  await expect(page.locator("input[name=quietStart]")).toHaveValue("21:30");
  // 06:45 + every 3 h, outside 21:30-06:45: 06:45, 09:45, 12:45, 15:45, 18:45
  await expect(page.locator(".times-preview")).toContainText(/6:45.*9:45.*12:45.*3:45.*6:45/);

  // Test buttons explain what to do when this device isn't subscribed yet.
  await page.getByRole("button", { name: "Send a test" }).first().click();
  await expect(page.locator(".toast").last()).toContainText(/subscribed|Enable|configured/i);

  const bad = await request.put("/api/settings", { data: { reminders: { intervalHours: 40 } } });
  expect(bad.status()).toBe(400);
  await request.put("/api/settings", { data: { reminders: { intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" }, morning: { time: "07:00" } } });
  await noHorizontalOverflow(page);
});

test("morning notification link opens that day's sloka, then the bouquet", async ({ page }) => {
  const data = await (await page.request.get("/data/gita-verses.json")).json();
  const { verseForDate } = await import("../../frontend/js/lib/verse.js");
  for (const day of ["2027-01-10", "2027-01-11"]) {
    const v = verseForDate(data.verses, day);
    await page.goto(`/#/sloka/${day}`);
    const card = page.locator(".verse-card");
    await expect(card.locator(".verse-ref")).toHaveText(`Bhagavad Gita · Chapter ${v.chapter}, Verse ${v.verse}`);
    await expect(card.locator(".sanskrit")).toContainText(v.sanskrit.split("\n")[0].trim());
    await expect(card.locator(".translit")).not.toBeEmpty();
    await expect(card.locator(".meaning")).toHaveText(v.meaning);
    await expect(card.locator(".eyebrow").first()).toContainText(day === "2027-01-10" ? /Sunday.*(January 10|10 January)/ : /Monday.*(January 11|11 January)/);
  }
  await page.locator(".home").click();
  await expect(page.locator(".home")).toHaveClass(/stage-bouquet/);
  // Today's link shows the same verse as Home.
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  await page.goto("/");
  const homeRef = await page.locator(".verse-ref").textContent();
  await page.goto(`/#/sloka/${today}`);
  await expect(page.locator(".verse-ref")).toHaveText(homeRef);
  await expect(page.locator(".eyebrow.subtle")).toContainText("Today's sloka");
});

test("a notification tap that launches the app lands on the right screen", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  // What the service worker saves when a notification is tapped.
  const save = (url, at) =>
    page.evaluate(async ([url, at]) => {
      const c = await caches.open("mfw-nav");
      await c.put("/__pending-route", new Response(JSON.stringify({ url, at })));
    }, [url, at]);
  await save(`${new URL(page.url()).origin}/#/sloka/2027-01-10`, Date.now());
  await page.goto("/"); // iOS may open the app at its start page
  await expect(page).toHaveURL(/#\/sloka\/2027-01-10$/);
  await expect(page.locator(".verse-card")).toBeVisible();
  // Used once: reopening doesn't redirect again. A stale tap is ignored.
  await page.goto("/#/mantra");
  await expect(page).toHaveURL(/#\/mantra$/);
  await save(`${new URL(page.url()).origin}/#/sloka/2027-01-11`, Date.now() - 10 * 60_000);
  await page.goto("/#/collection");
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/#\/collection$/);
});

test("service worker shows both notifications exactly as the server writes them", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chrome", "Push delivery is simulated through Chrome DevTools");
  await context.grantPermissions(["notifications"]);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  const { morningPayload, jaiPayload } = await import("../../backend/src/services/notifications.js");
  const cdp = await context.newCDPSession(page);
  const regs = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => regs.push(...e.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => regs.length).toBeGreaterThan(0);
  const origin = new URL(page.url()).origin;
  const deliver = (payload) =>
    cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId: regs[0].registrationId, data: JSON.stringify(payload) });
  const shown = () =>
    page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data?.url })));

  const morning = morningPayload("2027-01-10");
  await deliver(morning);
  await deliver(morning); // a duplicate delivery replaces, never stacks
  await expect.poll(async () => (await shown()).filter((n) => n.tag === morning.tag).length).toBe(1);
  const m = (await shown()).find((n) => n.tag === morning.tag);
  expect(m).toEqual({ title: morning.title, body: morning.body, tag: morning.tag, url: "/#/sloka/2027-01-10" });

  const jai = jaiPayload("2027-01-10 11:00");
  await deliver(jai);
  await expect.poll(async () => (await shown()).some((n) => n.tag === jai.tag)).toBe(true);
  const j = (await shown()).find((n) => n.tag === jai.tag);
  expect(j.title).toBe("Jai Shree Ram");
  expect(j.body).toBe("");
});

test("every tab renders without errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon|fonts\.g/.test(m.text()) && errors.push(m.text()));
  for (const tab of ["reminders", "mantra", "inspiration", "collection", "settings"]) {
    await page.goto(`/#/${tab}`);
    await expect(page.locator(`#tabbar a[data-tab=${tab}]`)).toHaveClass(/active/);
    await expect(page.locator(".page-head h1")).toBeVisible();
    await noHorizontalOverflow(page);
  }
  expect(errors).toEqual([]);
});

test("web push subscription works end to end (desktop Chrome)", async ({ page, context, request }, testInfo) => {
  // Browsers under automation cannot register with a real push service (Chrome
  // reports "Registration failed - permission denied"), so this runs only on
  // request: PUSH_E2E=1 with a browser profile that supports push.
  test.skip(!process.env.PUSH_E2E, "Set PUSH_E2E=1 to run against a real push service");
  test.skip(testInfo.project.name !== "desktop-chrome", "Chromium only");
  const health = await (await request.get("/api/health")).json();
  test.skip(!health.push, "VAPID keys not configured (run npm run setup)");
  await context.grantPermissions(["notifications"]);
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "Enable on this device" }).click();
  await expect(page.locator(".push-state")).toHaveText("Notifications are on for this device.", { timeout: 20_000 });
  const res = await request.post("/api/push/test", { data: { kind: "jai" } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.sent).toBeGreaterThanOrEqual(1); // accepted by the browser's push service
});
