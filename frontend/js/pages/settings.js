// Settings: automatic bouquet generation, notifications, morning sloka nudge,
// connection (access key) and preferences.
import { api, waitForJob } from "../lib/api.js";
import { getSettings, updateSettings, fetchSettings } from "../lib/settings.js";
import { enablePush, disablePush, pushSupport, currentSubscription } from "../lib/push.js";
import { load, save, remove } from "../lib/storage.js";
import { esc, toast, withLoading, formatDateTime, relativeTime } from "../lib/ui.js";

export async function render(root, { navigate }) {
  root.innerHTML = `<section class="page"><header class="page-head"><p class="eyebrow">Settings</p><h1>Preferences</h1></header>
    <div class="settings-body"><div class="loading-block"><span class="spinner"></span> Loading…</div></div>
    ${connectionCard()}</section>`;
  wireConnection(root);

  let settings, status, health;
  try {
    [settings, status, health] = await Promise.all([fetchSettings(), api("/status"), api("/health")]);
  } catch (err) {
    root.querySelector(".settings-body").innerHTML = `<div class="card glass error-card"><p>${esc(err.message)}</p><button class="btn" data-retry>Try again</button></div>`;
    root.querySelector("[data-retry]").onclick = () => render(root, { navigate });
    return;
  }
  const g = settings.generation;
  const support = pushSupport();
  const sub = await currentSubscription().catch(() => null);

  root.querySelector(".settings-body").innerHTML = `
    <form class="card glass form gen-form" novalidate>
      <h2>Automatic bouquets</h2>
      <label class="switch-row"><span><strong>Create bouquets automatically</strong><small>Runs on the server, even when the app is closed</small></span>
        <input type="checkbox" name="enabled" role="switch" ${g.enabled ? "checked" : ""} /></label>
      <div class="field"><span>Every</span>
        <div class="segmented" role="radiogroup">${[6, 12, 24].map((h) => `<label><input type="radio" name="intervalHours" value="${h}" ${g.intervalHours === h ? "checked" : ""} /><span>${h} hours</span></label>`).join("")}</div></div>
      <label class="switch-row"><span><strong>Notify me when a bouquet is ready</strong></span>
        <input type="checkbox" name="notifyOnBouquet" role="switch" ${settings.notifyOnBouquet ? "checked" : ""} /></label>
      <div class="status-box">
        <p><span class="muted">Status:</span> <strong class="gen-state">${!g.enabled ? "Off" : g.paused ? "Paused" : "Active"}</strong></p>
        <p><span class="muted">Last bouquet:</span> ${status.lastGeneratedAt ? `${esc(formatDateTime(status.lastGeneratedAt))}` : "none yet"}</p>
        <p><span class="muted">Next:</span> ${status.nextGenerationAt ? esc(relativeTime(status.nextGenerationAt)) : "—"}</p>
        ${status.lastGenerationError ? `<p class="warn-text">Last attempt failed: ${esc(status.lastGenerationError.message)} (${status.generationFailures} in a row). It will retry automatically.</p>` : ""}
      </div>
      <div class="btn-row">
        <button class="btn" type="button" data-action="pause" ${g.enabled ? "" : "disabled"}>${g.paused ? "Resume" : "Pause"}</button>
        <button class="btn btn-quiet" type="button" data-action="now">Create one now</button>
      </div>
      <p class="form-error" role="alert" hidden></p>
    </form>

    <div class="card glass">
      <h2>Notifications</h2>
      <p class="muted push-state"></p>
      <div class="btn-row">
        <button class="btn" type="button" data-action="push-on">Enable on this device</button>
        <button class="btn btn-quiet" type="button" data-action="push-test">Send test</button>
        <button class="btn btn-quiet" type="button" data-action="push-off">Turn off here</button>
      </div>
      <p class="muted small">Server push: ${health.push ? "configured" : "not configured (VAPID keys missing on the server)"} · ${status.pushSubscriptions} device${status.pushSubscriptions === 1 ? "" : "s"} subscribed.</p>
    </div>

    <form class="card glass form morning-form" novalidate>
      <h2>Morning sloka</h2>
      <label class="switch-row"><span><strong>Morning notification</strong><small>A gentle nudge to open today's verse</small></span>
        <input type="checkbox" name="enabled" role="switch" ${settings.morning.enabled ? "checked" : ""} /></label>
      <label class="field"><span>Time</span><input type="time" name="time" value="${esc(settings.morning.time)}" required /></label>
      <button class="btn" type="submit">Save</button>
    </form>

    <div class="card glass">
      <h2>Spiritual reminders</h2>
      <p class="muted">${settings.reminders.enabled ? `On · every ${settings.reminders.intervalHours} hours · quiet ${esc(settings.reminders.quietStart)}–${esc(settings.reminders.quietEnd)}` : "Off"}</p>
      <button class="btn" type="button" data-action="reminders">Reminder settings</button>
    </div>

    <div class="card glass">
      <h2>About</h2>
      <p class="muted small">Time zone: ${esc(settings.timezone)} · AI: ${esc(health.providers.text)} text, ${esc(health.providers.image)} images${health.providers.text === "mock" ? " (offline mode — add API keys to use real AI)" : ""}.</p>
      <p class="muted small">Verses: Sanskrit and transliteration from the Gita Supersite (IIT Kanpur); English by Shri Purohit Swami (1935).</p>
      <button class="btn btn-quiet" type="button" data-action="reset-verse">Reset verse history on this device</button>
    </div>`;

  // ---- Generation ----
  const form = root.querySelector(".gen-form");
  const errorEl = form.querySelector(".form-error");
  async function saveGeneration(patch, message) {
    errorEl.hidden = true;
    try {
      settings = await updateSettings(patch);
      toast(message, "success");
      render(root, { navigate });
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    }
  }
  form.enabled.onchange = () =>
    saveGeneration({ generation: { enabled: form.enabled.checked, paused: false } }, form.enabled.checked ? "Automatic bouquets on 💐" : "Automatic bouquets off");
  form.querySelectorAll("[name=intervalHours]").forEach((r) =>
    (r.onchange = () => saveGeneration({ generation: { intervalHours: Number(r.value) } }, `Every ${r.value} hours`)));
  form.notifyOnBouquet.onchange = () =>
    saveGeneration({ notifyOnBouquet: form.notifyOnBouquet.checked }, "Saved");
  form.querySelector("[data-action=pause]").onclick = (e) =>
    withLoading(e.currentTarget, "Saving…", () =>
      saveGeneration({ generation: { paused: !g.paused } }, g.paused ? "Resumed" : "Paused"));
  form.querySelector("[data-action=now]").onclick = (e) =>
    withLoading(e.currentTarget, "Arranging…", async () => {
      try {
        const { job } = await api("/bouquets/generate", { method: "POST" });
        const done = await waitForJob(job.id);
        toast(`“${done.result.bouquet.name}” is ready 💐`, "success");
        navigate(`#/collection/${done.result.bouquet.id}`);
      } catch (err) {
        errorEl.textContent = `${err.message} You can try again.`;
        errorEl.hidden = false;
      }
    });

  // ---- Notifications ----
  const pushState = root.querySelector(".push-state");
  const paintPush = (on) => {
    pushState.textContent = !support.supported ? support.reason : on ? "Notifications are on for this device." : ("Notification" in window && Notification.permission === "denied") ? "Blocked in device settings." : "Off for this device.";
  };
  paintPush(Boolean(sub));
  root.querySelector("[data-action=push-on]").onclick = (e) =>
    withLoading(e.currentTarget, "Enabling…", async () => {
      try {
        await enablePush();
        paintPush(true);
        toast("Notifications enabled", "success");
      } catch (err) {
        toast(err.message, "error", 6000);
      }
    });
  root.querySelector("[data-action=push-off]").onclick = (e) =>
    withLoading(e.currentTarget, "Turning off…", async () => {
      await disablePush();
      paintPush(false);
      toast("Notifications turned off on this device", "info");
    });
  root.querySelector("[data-action=push-test]").onclick = (e) =>
    withLoading(e.currentTarget, "Sending…", async () => {
      try {
        await api("/push/test", { method: "POST", body: {} });
        toast("Test sent", "success");
      } catch (err) {
        toast(err.message, "error", 6000);
      }
    });

  // ---- Morning ----
  const morning = root.querySelector(".morning-form");
  morning.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(morning.time.value)) return toast("Please choose a time.", "error");
    withLoading(morning.querySelector("[type=submit]"), "Saving…", async () => {
      try {
        await updateSettings({ morning: { enabled: morning.enabled.checked, time: morning.time.value } });
        toast("Morning sloka saved 🌅", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });
  });
  morning.enabled.addEventListener("change", () => morning.requestSubmit());

  root.querySelector("[data-action=reminders]").onclick = () => navigate("#/reminders");
  root.querySelector("[data-action=reset-verse]").onclick = () => {
    if (!confirm("Forget which verses you've seen on this device? Today's verse may change.")) return;
    remove("verseState");
    toast("Verse history cleared", "info");
  };
}

function connectionCard() {
  return `<form class="card glass form conn-form" novalidate>
    <h2>Connection</h2>
    <label class="field"><span>App access key</span>
      <input type="password" name="key" autocomplete="off" placeholder="Paste the key from your deployment" value="${esc(load("accessKey", ""))}" /></label>
    <p class="muted small">Kept only on this device. It protects your data on the server. Leave empty for local development.</p>
    <div class="btn-row"><button class="btn" type="submit">Save key</button><button class="btn btn-quiet" type="button" data-action="test-conn">Test connection</button></div>
  </form>`;
}

function wireConnection(root) {
  const form = root.querySelector(".conn-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const key = form.key.value.trim();
    if (key && key.length < 16) return toast("That key looks too short.", "error");
    save("accessKey", key);
    toast("Access key saved", "success");
    getSettings().catch(() => {});
  });
  form.querySelector("[data-action=test-conn]").onclick = (e) =>
    withLoading(e.currentTarget, "Testing…", async () => {
      try {
        await api("/status");
        toast("Connected ✓", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });
}
