// Spiritual Reminders: the Jai Shree Ram / Hare Krishna interaction and its schedule.
import { getSettings, updateSettings } from "../lib/settings.js";
import { enablePush, pushSupport, currentSubscription } from "../lib/push.js";
import { api } from "../lib/api.js";
import { esc, toast, withLoading, relativeTime } from "../lib/ui.js";

export async function render(root, { navigate }) {
  root.innerHTML = `<section class="page"><header class="page-head"><p class="eyebrow">Spiritual reminders</p><h1>Jai Shree Ram</h1></header><div class="loading-block"><span class="spinner"></span> Loading…</div></section>`;
  let settings;
  try {
    settings = await getSettings();
  } catch (err) {
    root.querySelector(".loading-block").outerHTML = `<div class="card glass error-card"><p>${esc(err.message)}</p><button class="btn" data-retry>Try again</button></div>`;
    root.querySelector("[data-retry]").onclick = () => render(root, { navigate });
    return;
  }
  const r = settings.reminders;
  const support = pushSupport();
  const sub = await currentSubscription().catch(() => null);
  const status = await api("/status").catch(() => null);

  root.querySelector(".page").innerHTML = `
    <header class="page-head"><p class="eyebrow">Spiritual reminders</p><h1>Jai Shree Ram</h1>
      <p class="muted">Every few hours, a gentle notification. Tap it for “Jai Shree Ram”, tap again for “Hare Krishna”, and once more to return to where you were.</p></header>

    <div class="card glass">
      <button class="btn btn-primary wide" type="button" data-action="try">Try the interaction now</button>
    </div>

    <form class="card glass form" novalidate>
      <label class="switch-row"><span><strong>Reminders</strong><small>Send “Jai Shree Ram” notifications</small></span>
        <input type="checkbox" name="enabled" role="switch" ${r.enabled ? "checked" : ""} /></label>

      <label class="field"><span>Frequency</span>
        <select name="intervalHours">${[1, 2, 3, 4, 5, 6, 8, 12].map((h) => `<option value="${h}" ${h === r.intervalHours ? "selected" : ""}>Every ${h} hour${h > 1 ? "s" : ""}${h === 4 ? " (recommended)" : ""}</option>`).join("")}</select></label>

      <div class="field-row">
        <label class="field"><span>Quiet from</span><input type="time" name="quietStart" value="${esc(r.quietStart)}" required /></label>
        <label class="field"><span>Quiet until</span><input type="time" name="quietEnd" value="${esc(r.quietEnd)}" required /></label>
      </div>
      <p class="muted small">No reminders during quiet hours. Set both times the same to turn quiet hours off.</p>
      <button class="btn" type="submit">Save reminder settings</button>
      <p class="form-error" role="alert" hidden></p>
    </form>

    <div class="card glass notif-card">
      <h2>Notifications on this device</h2>
      <p class="muted notif-status"></p>
      <div class="btn-row"><button class="btn" type="button" data-action="enable">Enable notifications</button>
      <button class="btn btn-quiet" type="button" data-action="test">Send a test reminder</button></div>
      ${status?.lastReminderAt ? `<p class="muted small">Last reminder ${esc(relativeTime(status.lastReminderAt))}.</p>` : ""}
    </div>`;

  const notifStatus = root.querySelector(".notif-status");
  const enableBtn = root.querySelector("[data-action=enable]");
  function paintStatus(subscribed) {
    if (!support.supported) {
      notifStatus.textContent = support.reason;
      enableBtn.disabled = true;
    } else if (subscribed) {
      notifStatus.textContent = "Notifications are on for this device.";
      enableBtn.textContent = "Re-connect notifications";
    } else if ("Notification" in window && Notification.permission === "denied") {
      notifStatus.textContent = "Notifications are blocked. Allow them in your device settings for this app.";
    } else {
      notifStatus.textContent = "Notifications are off for this device. Tap Enable to allow them.";
    }
  }
  paintStatus(Boolean(sub));

  root.querySelector("[data-action=try]").onclick = () => navigate("#/jai");
  enableBtn.onclick = (e) =>
    withLoading(e.currentTarget, "Enabling…", async () => {
      try {
        await enablePush();
        paintStatus(true);
        toast("Notifications enabled 🙏", "success");
      } catch (err) {
        toast(err.message, "error", 6000);
      }
    });
  root.querySelector("[data-action=test]").onclick = (e) =>
    withLoading(e.currentTarget, "Sending…", async () => {
      try {
        await api("/push/test", { method: "POST", body: { kind: "jai" } });
        toast("Test reminder sent. It should arrive in a few seconds.", "success");
      } catch (err) {
        toast(err.message, "error", 6000);
      }
    });

  const form = root.querySelector("form");
  const errorEl = form.querySelector(".form-error");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const patch = {
      reminders: {
        enabled: form.enabled.checked,
        intervalHours: Number(fd.get("intervalHours")),
        quietStart: fd.get("quietStart"),
        quietEnd: fd.get("quietEnd"),
      },
    };
    if (!/^\d{2}:\d{2}$/.test(patch.reminders.quietStart) || !/^\d{2}:\d{2}$/.test(patch.reminders.quietEnd)) {
      errorEl.textContent = "Please choose both quiet-hour times.";
      errorEl.hidden = false;
      return;
    }
    errorEl.hidden = true;
    withLoading(form.querySelector("[type=submit]"), "Saving…", async () => {
      try {
        await updateSettings(patch);
        toast(patch.reminders.enabled ? "Reminders saved 🙏" : "Reminders turned off", "success");
        if (patch.reminders.enabled && !(await currentSubscription().catch(() => null)) && support.supported) {
          toast("Now tap “Enable notifications” so this device can receive them.", "info", 6000);
        }
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      }
    });
  });
  form.enabled.addEventListener("change", () => form.requestSubmit());
}
