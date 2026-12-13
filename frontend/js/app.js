// App shell: hash router, tab bar, theme per screen, service worker, and
// "remember where I was" so the Jai Shree Ram interaction can return there.
import { load, save } from "./lib/storage.js";
import { toast } from "./lib/ui.js";
import { cachedSettings, getSettings, updateSettings } from "./lib/settings.js";

const PAGES = {
  home: { load: () => import("./pages/home.js"), theme: "dark", immersive: true },
  sloka: { load: () => import("./pages/home.js"), theme: "dark", immersive: true }, // #/sloka/YYYY-MM-DD
  jai: { load: () => import("./pages/jai.js"), theme: "night", immersive: true },
  reminders: { load: () => import("./pages/reminders.js"), theme: "dark" },
  mantra: { load: () => import("./pages/mantra.js"), theme: "dark" },
  inspiration: { load: () => import("./pages/inspiration.js"), theme: "light" },
  collection: { load: () => import("./pages/collection.js"), theme: "light" },
  settings: { load: () => import("./pages/settings.js"), theme: "dark" },
};

const app = document.getElementById("app");
const tabbar = document.getElementById("tabbar");
let current = null; // { name, cleanup }
let renderSeq = 0;

export function parseRoute(hash = location.hash) {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const name = parts[0] && PAGES[parts[0]] ? parts[0] : "home";
  return { name, params: parts.slice(1), hash: `#/${parts.join("/")}` };
}

// The last screen that isn't the Jai interaction. Persisted so that a
// notification that cold-launches the app can still return you there.
export function returnRoute() {
  return load("lastRoute", "#/");
}

export function navigate(hash, { replace = false } = {}) {
  if (replace || location.hash === hash) {
    if (replace) history.replaceState(null, "", hash);
    render();
  } else {
    location.hash = hash; // fires hashchange -> render
  }
}

async function render() {
  const route = parseRoute();
  const page = PAGES[route.name];
  const seq = ++renderSeq;
  if (route.name !== "jai") save("lastRoute", route.hash === "#/" ? "#/" : route.hash);

  document.body.classList.remove("theme-dark", "theme-light", "theme-night");
  document.body.classList.add(`theme-${page.theme}`);
  document.body.classList.toggle("immersive", Boolean(page.immersive));
  tabbar.querySelectorAll("a").forEach((a) => {
    const active = a.dataset.tab === route.name;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });

  try {
    current?.cleanup?.();
  } catch {
    /* ignore */
  }
  app.classList.remove("page-in");
  try {
    const mod = await page.load();
    if (seq !== renderSeq) return; // a newer navigation won
    app.innerHTML = "";
    const cleanup = await mod.render(app, { params: route.params, navigate, returnRoute });
    if (seq !== renderSeq) return cleanup?.();
    current = { name: route.name, cleanup };
    void app.offsetWidth; // reflow so the fade-in transition runs
    app.classList.add("page-in");
    app.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (err) {
    console.error(err);
    app.innerHTML = `<section class="page"><div class="card glass error-card"><h2>Something went wrong</h2><p>${String(err.message || err)}</p><button class="btn" onclick="location.reload()">Reload</button></div></section>`;
  }
}

window.addEventListener("hashchange", render);
// Host badge (Netlify free plan): make room for it below the tab bar.
if (document.querySelector("script[data-nf-variant='public']")) document.documentElement.classList.add("host-badge");

// One message at a time, and only about the key that was actually sent: a
// request that started before the key was saved must not report it as wrong.
let lastKeyToast = 0;
window.addEventListener("mfw:unauthorised", (e) => {
  const key = load("accessKey", "");
  if (e.detail && "key" in e.detail && e.detail.key !== key) return;
  if (Date.now() - lastKeyToast < 4000) return;
  lastKeyToast = Date.now();
  if (!key) toast("Enter your app access key in Settings to connect.", "warn");
  else toast("Your access key was not accepted. Check it in Settings.", "error");
});

// Messages from the service worker (notification taps while the app is open).
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "navigate" && typeof e.data.url === "string") {
      const hash = new URL(e.data.url, location.origin).hash || "#/";
      navigate(hash);
    }
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => console.warn("Service worker registration failed", err));
  });
}

// Keep the server's timezone in step with the phone, for quiet hours and the
// morning sloka. Checked on every launch, so travel and timezone changes follow you.
async function syncTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const s = cachedSettings() || (await getSettings());
    if (tz && s && s.timezone !== tz) await updateSettings({ timezone: tz });
  } catch {
    /* offline or not connected yet */
  }
}

// A notification tap that launched the app: the service worker saved where to
// go. Used once, and only if recent, so an old tap never redirects later.
export async function takePendingRoute() {
  if (!("caches" in window)) return null;
  try {
    const cache = await caches.open("mfw-nav");
    const res = await cache.match("/__pending-route");
    if (!res) return null;
    await cache.delete("/__pending-route");
    const { url, at } = await res.json();
    if (Date.now() - at > 2 * 60_000) return null;
    return new URL(url, location.origin).hash || "#/";
  } catch {
    return null;
  }
}

async function followPendingRoute() {
  const hash = await takePendingRoute();
  if (hash && hash !== location.hash) navigate(hash, { replace: true });
}

// Keep this device's push subscription registered with the server. iOS can
// renew a subscription quietly; re-sending it on every launch means
// notifications keep arriving without you having to re-enable them.
async function refreshPush() {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted" || !load("accessKey", "")) return;
    const { enablePush } = await import("./lib/push.js");
    await enablePush({ silent: true });
  } catch {
    /* offline, or push not configured */
  }
}

render();
followPendingRoute();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") followPendingRoute();
});
syncTimezone();
refreshPush();
