// User settings: defaults, validation and merging. The same rules are applied
// to every PUT so invalid values never reach storage.

export const FONTS = [
  "cormorant", "playfair", // elegant serif
  "caveat", "homemade", // handwritten
  "greatvibes", "dancing", // script
  "jost", "inter", // minimalist
];
export const GENERATION_INTERVALS = [6, 12, 24];

export function defaultSettings() {
  return {
    timezone: "UTC",
    reminders: { enabled: false, intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" },
    morning: { enabled: false, time: "07:00" },
    generation: { enabled: false, intervalHours: 24, paused: false },
    notifyOnBouquet: true,
    mantra: {
      text: "",
      font: "cormorant",
      size: 34,
      color: "#f3d7dd",
      align: "center",
      lineHeight: 1.5,
      letterSpacing: 0.02,
    },
  };
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX = /^#[0-9a-f]{6}$/i;

function check(cond, msg) {
  if (!cond) throw new ValidationError(msg);
}

function validTimezone(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Merge a partial update into current settings, validating every field present.
export function mergeSettings(current, patch) {
  check(isObj(patch), "Settings must be an object.");
  const next = structuredClone(current);

  if ("timezone" in patch) {
    check(typeof patch.timezone === "string" && validTimezone(patch.timezone), "Unknown timezone.");
    next.timezone = patch.timezone;
  }
  if ("notifyOnBouquet" in patch) {
    check(typeof patch.notifyOnBouquet === "boolean", "notifyOnBouquet must be true or false.");
    next.notifyOnBouquet = patch.notifyOnBouquet;
  }
  if ("reminders" in patch) {
    const r = patch.reminders;
    check(isObj(r), "reminders must be an object.");
    if ("enabled" in r) check(typeof r.enabled === "boolean", "reminders.enabled must be true or false.");
    if ("intervalHours" in r)
      check(Number.isInteger(r.intervalHours) && r.intervalHours >= 1 && r.intervalHours <= 12,
        "Reminder frequency must be a whole number of hours between 1 and 12.");
    if ("quietStart" in r) check(TIME.test(r.quietStart), "Quiet hours start must look like 22:00.");
    if ("quietEnd" in r) check(TIME.test(r.quietEnd), "Quiet hours end must look like 07:00.");
    Object.assign(next.reminders, pick(r, ["enabled", "intervalHours", "quietStart", "quietEnd"]));
  }
  if ("morning" in patch) {
    const m = patch.morning;
    check(isObj(m), "morning must be an object.");
    if ("enabled" in m) check(typeof m.enabled === "boolean", "morning.enabled must be true or false.");
    if ("time" in m) check(TIME.test(m.time), "Morning time must look like 07:00.");
    Object.assign(next.morning, pick(m, ["enabled", "time"]));
  }
  if ("generation" in patch) {
    const g = patch.generation;
    check(isObj(g), "generation must be an object.");
    if ("enabled" in g) check(typeof g.enabled === "boolean", "generation.enabled must be true or false.");
    if ("paused" in g) check(typeof g.paused === "boolean", "generation.paused must be true or false.");
    if ("intervalHours" in g)
      check(GENERATION_INTERVALS.includes(g.intervalHours), "Generation frequency must be 6, 12 or 24 hours.");
    Object.assign(next.generation, pick(g, ["enabled", "paused", "intervalHours"]));
  }
  if ("mantra" in patch) {
    const m = patch.mantra;
    check(isObj(m), "mantra must be an object.");
    if ("text" in m) {
      check(typeof m.text === "string", "Mantra text must be text.");
      check(m.text.length <= 600, "Mantra is limited to 600 characters.");
    }
    if ("font" in m) check(FONTS.includes(m.font), "Unknown mantra font.");
    if ("size" in m) check(typeof m.size === "number" && m.size >= 16 && m.size <= 80, "Mantra size must be 16–80.");
    if ("color" in m) check(typeof m.color === "string" && HEX.test(m.color), "Mantra colour must be a hex colour like #f3d7dd.");
    if ("align" in m) check(["left", "center", "right"].includes(m.align), "Alignment must be left, center or right.");
    if ("lineHeight" in m)
      check(typeof m.lineHeight === "number" && m.lineHeight >= 1 && m.lineHeight <= 2.6, "Line spacing must be 1–2.6.");
    if ("letterSpacing" in m)
      check(typeof m.letterSpacing === "number" && m.letterSpacing >= -0.05 && m.letterSpacing <= 0.4,
        "Letter spacing must be between -0.05 and 0.4.");
    Object.assign(next.mantra, pick(m, ["text", "font", "size", "color", "align", "lineHeight", "letterSpacing"]));
  }
  return next;
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out;
}

// Fill in any fields added in newer versions.
export function withDefaults(stored) {
  const d = defaultSettings();
  if (!stored) return d;
  return {
    ...d,
    ...stored,
    reminders: { ...d.reminders, ...stored.reminders },
    morning: { ...d.morning, ...stored.morning },
    generation: { ...d.generation, ...stored.generation },
    mantra: { ...d.mantra, ...stored.mantra },
  };
}
