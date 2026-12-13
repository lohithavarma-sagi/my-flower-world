// Pure scheduling rules, shared by the scheduler and the status endpoint.
// The scheduler wakes every 15 minutes, so a small slack keeps a 4-hour
// reminder from slipping to 4h15m.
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

// Quiet hours may wrap midnight (22:00 -> 07:00). Equal start/end = no quiet hours.
export function isQuietHours(date, timeZone, quietStart, quietEnd) {
  const start = toMinutes(quietStart);
  const end = toMinutes(quietEnd);
  if (start === end) return false;
  const now = localParts(date, timeZone).minutes;
  return start < end ? now >= start && now < end : now >= start || now < end;
}

export function reminderDue({ settings, state, now }) {
  const r = settings.reminders;
  if (!r.enabled) return false;
  if (isQuietHours(now, settings.timezone, r.quietStart, r.quietEnd)) return false;
  const last = state.lastReminderAt ? Date.parse(state.lastReminderAt) : 0;
  return now.getTime() - last >= r.intervalHours * HOUR - TICK_SLACK_MS;
}

// Morning sloka notification: once per local day, within 3 hours after the chosen time.
export function morningDue({ settings, state, now }) {
  const m = settings.morning;
  if (!m.enabled) return false;
  const { date, minutes } = localParts(now, settings.timezone);
  if (state.lastMorningDate === date) return false;
  const target = toMinutes(m.time);
  return minutes >= target && minutes < target + 180;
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
