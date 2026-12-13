// Pure scheduling rules, shared by the scheduler and the status endpoint.
// The scheduler wakes every 5 minutes on Netlify (15 on AWS, 1 locally).
// All times are local wall-clock times in the user's timezone (synced from the
// phone), computed with Intl, so daylight saving changes are handled.
const HOUR = 3600_000;
export const TICK_SLACK_MS = 8 * 60_000;

// Local wall-clock parts for a timezone.
export function localParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

const pad = (n) => String(n).padStart(2, "0");
const hhmm = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

// Quiet hours may wrap midnight (22:00 -> 07:00). Equal start/end = no quiet hours.
export function isQuietMinutes(minutes, quietStart, quietEnd) {
  const start = toMinutes(quietStart);
  const end = toMinutes(quietEnd);
  if (start === end) return false;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

export function isQuietHours(date, timeZone, quietStart, quietEnd) {
  return isQuietMinutes(localParts(date, timeZone).minutes, quietStart, quietEnd);
}

// A reminder that is this late is skipped rather than sent (the phone was
// unreachable, or the clock jumped forward for daylight saving).
export const REMINDER_WINDOW_MIN = 90;

// Jai Shree Ram reminders run on fixed local clock times, counted from the end
// of quiet hours: with quiet hours 22:00-07:00 and every 4 hours, that is
// 07:00, 11:00, 15:00 and 19:00, every day. Fixed times don't drift, follow
// daylight saving (wall-clock times), and give each reminder a key
// ("2026-03-08 11:00") so it can only ever be sent once.
//
// Returns { key, time } when a reminder is due now, otherwise null.
export function reminderSlotDue({ settings, state, now }) {
  const r = settings.reminders;
  if (!r.enabled) return null;
  const { minutes } = localParts(now, settings.timezone);
  const anchor = toMinutes(r.quietEnd);
  const step = r.intervalHours * 60;
  const sinceAnchor = (minutes - anchor + 1440) % 1440;
  const slot = Math.floor(sinceAnchor / step) * step; // minutes after the anchor
  const late = sinceAnchor - slot;
  if (late >= REMINDER_WINDOW_MIN) return null;
  const slotMinutes = (anchor + slot) % 1440;
  if (isQuietMinutes(slotMinutes, r.quietStart, r.quietEnd)) return null;
  // The slot's own calendar date (a 00:30 check may belong to a 23:00 slot).
  const slotDate = localParts(new Date(now.getTime() - late * 60_000), settings.timezone).date;
  const key = `${slotDate} ${hhmm(slotMinutes)}`;
  if (state.lastReminderSlot === key) return null;
  return { key, time: hhmm(slotMinutes) };
}

// The next reminder times (for the Reminders screen).
export function reminderTimes(reminders) {
  const anchor = toMinutes(reminders.quietEnd);
  const step = reminders.intervalHours * 60;
  const out = [];
  for (let m = 0; m < 1440; m += step) {
    const t = (anchor + m) % 1440;
    if (!isQuietMinutes(t, reminders.quietStart, reminders.quietEnd)) out.push(hhmm(t));
  }
  return out;
}

// Morning sloka notification: once per local day, within 3 hours after the chosen time.
export function morningDue({ settings, state, now }) {
  const m = settings.morning;
  if (!m.enabled) return null;
  const { date, minutes } = localParts(now, settings.timezone);
  if (state.lastMorningDate === date) return null;
  const target = toMinutes(m.time);
  return minutes >= target && minutes < target + 180 ? { date } : null;
}

export function nextGenerationAt({ settings, state }) {
  const g = settings.generation;
  if (!g.enabled || g.paused) return null;
  const last = state.lastGeneratedAt ? Date.parse(state.lastGeneratedAt) : 0;
  let next = last + g.intervalHours * HOUR;
  if (state.nextRetryAt) next = Math.max(next, Date.parse(state.nextRetryAt));
  return new Date(next);
}

export function generationDue({ settings, state, now }) {
  const next = nextGenerationAt({ settings, state });
  if (!next) return false;
  return now.getTime() >= next.getTime() - TICK_SLACK_MS;
}

// Exponential backoff after failed automatic generations: 15m, 30m, 1h, 2h... capped at 6h.
export function retryDelayMs(failures) {
  return Math.min(15 * 60_000 * 2 ** Math.max(0, failures - 1), 6 * HOUR);
}
