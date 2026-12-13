// Notifications: the two notification systems, each with its own settings and
// a "send a test" button that sends the real notification text.
//   1. Morning sloka: once a day at your chosen time; tap opens that day's verse.
//   2. Jai Shree Ram: at fixed times every few hours; no tap needed.
// Both are sent by the server, so they arrive when the app is closed.
import { getSettings, updateSettings } from "../lib/settings.js";
import { enablePush, pushSupport, currentSubscription } from "../lib/push.js";
import { api } from "../lib/api.js";
import { localDateKey } from "../lib/verse.js";
import { esc, toast, withLoading, relativeTime, isIOS, isStandalone } from "../lib/ui.js";

const INTERVALS = [1, 2, 3, 4, 5, 6, 8, 12];

function reminderTimes(r) {
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const quiet = (m) => {
    const s = toMin(r.quietStart), e = toMin(r.quietEnd);
    if (s === e) return false;
    return s < e ? m >= s && m < e : m >= s || m < e;
  };
  const out = [];
  for (let m = 0; m < 1440; m += r.intervalHours * 60) {
    const t = (toMin(r.quietEnd) + m) % 1440;
    if (!quiet(t)) out.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
  }
  return out;
}

const prettyTime = (hhmm) =>
  new Date(`2000-01-01T${hhmm}:00`).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export async function render(root, { navigate }) {
  root.innerHTML = `<section class="page"><header class="page-head"><p class="eyebrow">Notifications</p><h1>Gentle reminders</h1></header><div class="loading-block"><span class="spinner"></span> Loading…</div></section>`;
  let settings;
  try {
    settings = await getSettings();
  } catch (err) {
    root.querySelector(".loading-block").outerHTML = `<div class="card glass error-card"><p>${esc(err.message)}</p><button class="btn" data-retry>Try again</button></div>`;
    root.querySelector("[data-retry]").onclick = () => render(root, { navigate });
    return;
  }
  const support = pushSupport();
  const sub = await currentSubscription().catch(() => null);
  const status = await api("/status").catch(() => null);
  const m = settings.morning;
  const r = settings.reminders;

  root.querySelector(".page").innerHTML = `
    <header class="page-head"><p class="eyebrow">Notifications</p><h1>Gentle reminders</h1>
      <p class="muted">Two quiet notifications, sent from the server, so they arrive even when the app is closed.</p></header>

    <div class="card glass notif-card">
      <h2>This iPhone</h2>
      <p class="muted notif-status"></p>
      <ol class="muted small setup-steps" hidden>
        <li>In Safari, tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.</li>
        <li>Open My Flower World from the Home Screen icon.</li>
        <li>Come back here and tap <strong>Allow notifications</strong>.</li>
      </ol>
      <button class="btn btn-primary wide" type="button" data-action="enable">Allow notifications</button>
    </div>

    <form class="card glass form morning-form" novalidate>
      <h2>🌸 Morning sloka</h2>
      <p class="muted small">Once each morning: that day's verse, with its first Sanskrit line and the start of its meaning. Tap it to open the full sloka, then reveal your bouquet.</p>
      <label class="switch-row"><span><strong>Morning sloka</strong><small>One notification a day</small></span>
        <input type="checkbox" name="enabled" role="switch" ${m.enabled ? "checked" : ""} /></label>
      <label class="field"><span>Time</span><input type="time" name="time" value="${esc(m.time)}" required /></label>
      <div class="btn-row"><button class="btn" type="submit">Save</button>
        <button class="btn btn-quiet" type="button" data-action="test-morning">Send a test</button></div>
    </form>

    <form class="card glass form jai-form" novalidate>
      <h2>🙏 Jai Shree Ram</h2>
      <p class="muted small">A notification that simply says “Jai Shree Ram”. Nothing to tap. It appears and stays out of your way.</p>
      <label class="switch-row"><span><strong>Jai Shree Ram</strong><small>At set times through the day</small></span>
        <input type="checkbox" name="enabled" role="switch" ${r.enabled ? "checked" : ""} /></label>
      <label class="field"><span>Every</span>
        <select name="intervalHours">${INTERVALS.map((h) => `<option value="${h}" ${h === r.intervalHours ? "selected" : ""}>${h} hour${h > 1 ? "s" : ""}${h === 4 ? " (recommended)" : ""}</option>`).join("")}</select></label>
      <div class="field-row">
        <label class="field"><span>Quiet from</span><input type="time" name="quietStart" value="${esc(r.quietStart)}" required /></label>
        <label class="field"><span>Quiet until</span><input type="time" name="quietEnd" value="${esc(r.quietEnd)}" required /></label>
      </div>
      <p class="muted small times-preview"></p>
      <div class="btn-row"><button class="btn" type="submit">Save</button>
        <button class="btn btn-quiet" type="button" data-action="test-jai">Send a test</button></div>
      <p class="form-error" role="alert" hidden></p>
      ${status?.lastReminderAt ? `<p class="muted small">Last sent ${esc(relativeTime(status.lastReminderAt))}.</p>` : ""}
    </form>

    <div class="card glass">
      <h2>The Jai Shree Ram moment</h2>
      <p class="muted small">Tap for “Jai Shree Ram”, again for “Hare Krishna”, and once more to return. Tapping a reminder opens it too.</p>
      <button class="btn wide" type="button" data-action="try">Open it now</button>
    </div>

    <p class="muted small center">Times follow this iPhone's time zone (${esc(settings.timezone)}), including daylight saving.</p>`;

  // ---- This device ----
  const notifStatus = root.querySelector(".notif-status");
  const enableBtn = root.querySelector("[data-action=enable]");
  const steps = root.querySelector(".setup-steps");
  function paintStatus(subscribed) {
    steps.hidden = true;
    enableBtn.hidden = false;
    enableBtn.disabled = false;
    if (!support.supported) {
      const needsHomeScreen = isIOS() && !isStandalone();
      notifStatus.textContent = needsHomeScreen ? "iPhone sends notifications to apps on your Home Screen (iOS 16.4 or later). Three steps:" : support.reason;
      steps.hidden = !needsHomeScreen;
      enableBtn.hidden = true;
    } else if (subscribed) {
      notifStatus.textContent = "Notifications are on for this device ✓";
      enableBtn.textContent = "Re-connect notifications";
      enableBtn.classList.remove("btn-primary");
    } else if (Notification.permission === "denied") {
      notifStatus.textContent = "Notifications are turned off for this app. Turn them on in iPhone Settings → Notifications → My Flower World, then tap below.";
      enableBtn.textContent = "Try again";
    } else {
      notifStatus.textContent = "iPhone will ask once whether My Flower World may send notifications. Tap Allow.";
    }
  }
  paintStatus(Boolean(sub) && support.supported && Notification.permission === "granted");

  enableBtn.onclick = (e) =>
    withLoading(e.currentTarget, "Asking…", async () => {
      try {
        await enablePush();
        paintStatus(true);
        toast("Notifications are on 🌸", "success");
      } catch (err) {
        paintStatus(false);
        toast(err.message, "error", 7000);
      }
    });

  async function sendTest(btn, body) {
    return withLoading(btn, "Sending…", async () => {
      try {
        if (support.supported && Notification.permission === "granted" && !(await currentSubscription())) await enablePush({ silent: true });
        await api("/push/test", { method: "POST", body });
        toast("Sent. Lock your phone or leave the app; it arrives within a few seconds.", "success", 6000);
      } catch (err) {
        toast(err.message, "error", 7000);
      }
    });
  }
  root.querySelector("[data-action=test-morning]").onclick = (e) => sendTest(e.currentTarget, { kind: "morning", date: localDateKey() });
  root.querySelector("[data-action=test-jai]").onclick = (e) => sendTest(e.currentTarget, { kind: "jai" });
  root.querySelector("[data-action=try]").onclick = () => navigate("#/jai");

  // Saving a schedule also offers to turn on notifications for this device.
  async function afterSave(enabled) {
    if (enabled && support.supported && !(await currentSubscription().catch(() => null))) {
      toast("Now tap “Allow notifications” so this iPhone can receive them.", "info", 6000);
    }
  }

  // ---- Morning sloka ----
  const morning = root.querySelector(".morning-form");
  morning.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(morning.time.value)) return toast("Please choose a time.", "error");
    withLoading(morning.querySelector("[type=submit]"), "Saving…", async () => {
      try {
        await updateSettings({ morning: { enabled: morning.enabled.checked, time: morning.time.value } });
        toast(morning.enabled.checked ? `Morning sloka at ${prettyTime(morning.time.value)} 🌸` : "Morning sloka turned off", "success");
        afterSave(morning.enabled.checked);
      } catch (err) {
        toast(err.message, "error");
      }
    });
  });
  morning.enabled.addEventListener("change", () => morning.requestSubmit());

  // ---- Jai Shree Ram ----
  const form = root.querySelector(".jai-form");
  const errorEl = form.querySelector(".form-error");
  const preview = form.querySelector(".times-preview");
  const current = () => ({
    enabled: form.enabled.checked,
    intervalHours: Number(form.intervalHours.value),
    quietStart: form.quietStart.value,
    quietEnd: form.quietEnd.value,
  });
  const paintTimes = () => {
    const c = current();
    if (!/^\d{2}:\d{2}$/.test(c.quietStart) || !/^\d{2}:\d{2}$/.test(c.quietEnd)) return;
    const times = reminderTimes(c);
    preview.textContent = times.length
      ? `Each day at ${times.map(prettyTime).join(", ")}.`
      : "No times outside quiet hours. Shorten the quiet hours or the interval.";
  };
  paintTimes();
  form.addEventListener("input", paintTimes);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const patch = { reminders: current() };
    if (!/^\d{2}:\d{2}$/.test(patch.reminders.quietStart) || !/^\d{2}:\d{2}$/.test(patch.reminders.quietEnd)) {
      errorEl.textContent = "Please choose both quiet-hour times.";
      errorEl.hidden = false;
      return;
    }
    errorEl.hidden = true;
    withLoading(form.querySelector("[type=submit]"), "Saving…", async () => {
      try {
        await updateSettings(patch);
        toast(patch.reminders.enabled ? "Jai Shree Ram reminders saved 🙏" : "Jai Shree Ram reminders turned off", "success");
        afterSave(patch.reminders.enabled);
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      }
    });
  });
  form.enabled.addEventListener("change", () => form.requestSubmit());
}
