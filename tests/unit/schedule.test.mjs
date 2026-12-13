import test from "node:test";
import assert from "node:assert/strict";
import { isQuietHours, reminderSlotDue, reminderTimes, morningDue, generationDue, retryDelayMs, nextGenerationAt } from "../../backend/src/lib/schedule.js";
import { defaultSettings } from "../../backend/src/lib/settings.js";

const settingsWith = (patch) => {
  const s = defaultSettings();
  s.timezone = "America/Toronto";
  return { ...s, ...patch, reminders: { ...s.reminders, ...patch.reminders }, generation: { ...s.generation, ...patch.generation }, morning: { ...s.morning, ...patch.morning } };
};
// 2027-06-15 is EDT (UTC-4). 14:00 UTC = 10:00 local.
const at = (utc) => new Date(`2027-06-15T${utc}:00Z`);

test("quiet hours wrap past midnight", () => {
  const tz = "America/Toronto";
  assert.equal(isQuietHours(at("03:00"), tz, "22:00", "07:00"), true); // 23:00 local
  assert.equal(isQuietHours(at("10:00"), tz, "22:00", "07:00"), true); // 06:00 local
  assert.equal(isQuietHours(at("11:00"), tz, "22:00", "07:00"), false); // 07:00 local
  assert.equal(isQuietHours(at("14:00"), tz, "13:00", "15:00"), false); // 10:00 local
  assert.equal(isQuietHours(at("18:00"), tz, "13:00", "15:00"), true); // 14:00 local
  assert.equal(isQuietHours(at("18:00"), tz, "09:00", "09:00"), false); // equal = off
});

test("Jai Shree Ram at fixed local times from the end of quiet hours", () => {
  const s = settingsWith({ reminders: { enabled: true, intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" } });
  assert.deepEqual(reminderTimes(s.reminders), ["07:00", "11:00", "15:00", "19:00"]);
  // 11:00 EDT = 15:00 UTC.
  assert.deepEqual(reminderSlotDue({ settings: s, state: {}, now: at("15:00") }), { key: "2027-06-15 11:00", time: "11:00" });
  assert.deepEqual(reminderSlotDue({ settings: s, state: {}, now: at("15:04") })?.key, "2027-06-15 11:00"); // 5-minute tick
  assert.equal(reminderSlotDue({ settings: s, state: { lastReminderSlot: "2027-06-15 11:00" }, now: at("15:05") }), null); // already sent
  assert.equal(reminderSlotDue({ settings: s, state: {}, now: at("16:45") }), null); // 12:45: too late for 11:00, too early for 15:00
  assert.equal(reminderSlotDue({ settings: s, state: { lastReminderSlot: "2027-06-15 11:00" }, now: at("19:00") })?.key, "2027-06-15 15:00");
  assert.equal(reminderSlotDue({ settings: s, state: {}, now: at("03:00") }), null); // 23:00, quiet
  assert.equal(reminderSlotDue({ settings: settingsWith({}), state: {}, now: at("15:00") }), null); // disabled
});

test("every tick over a whole day sends each reminder exactly once", () => {
  for (const intervalHours of [1, 2, 3, 4, 5, 6, 8, 12]) {
    const s = settingsWith({ reminders: { enabled: true, intervalHours, quietStart: "22:00", quietEnd: "07:00" } });
    const state = {};
    const sent = [];
    for (let t = Date.parse("2027-06-15T04:00:00Z"); t < Date.parse("2027-06-16T04:00:00Z"); t += 5 * 60_000) {
      const due = reminderSlotDue({ settings: s, state, now: new Date(t) });
      if (due) { state.lastReminderSlot = due.key; sent.push(due.time); }
    }
    assert.deepEqual(sent, reminderTimes(s.reminders), `every ${intervalHours}h`);
    assert.equal(new Set(sent).size, sent.length);
  }
});

test("reminders keep their wall-clock times across daylight saving changes", () => {
  const s = settingsWith({ reminders: { enabled: true, intervalHours: 4, quietStart: "22:00", quietEnd: "07:00" } });
  for (const [from, to] of [["2027-03-13T04:00:00Z", "2027-03-15T04:00:00Z"], ["2027-11-06T04:00:00Z", "2027-11-08T04:00:00Z"]]) {
    const state = {};
    const sent = [];
    for (let t = Date.parse(from); t < Date.parse(to); t += 5 * 60_000) {
      const due = reminderSlotDue({ settings: s, state, now: new Date(t) });
      if (due) { state.lastReminderSlot = due.key; sent.push(due.key); }
    }
    assert.equal(sent.length, 8, `${from}: ${sent.join(", ")}`);
    assert.ok(sent.every((k) => /(07|11|15|19):00$/.test(k)), sent.join(", "));
  }
});

test("no quiet hours: reminders count from midnight; a reminder late at night belongs to its own day", () => {
  const s = settingsWith({ reminders: { enabled: true, intervalHours: 6, quietStart: "00:00", quietEnd: "00:00" } });
  assert.deepEqual(reminderTimes(s.reminders), ["00:00", "06:00", "12:00", "18:00"]);
  const s2 = settingsWith({ reminders: { enabled: true, intervalHours: 4, quietStart: "01:00", quietEnd: "07:00" } });
  // 23:00 slot checked at 00:10 the next day (04:10 UTC on the 16th) keeps the 15th's date.
  assert.equal(reminderSlotDue({ settings: s2, state: {}, now: new Date("2027-06-16T04:10:00Z") })?.key, "2027-06-15 23:00");
  assert.equal(reminderSlotDue({ settings: s2, state: {}, now: new Date("2027-06-16T04:30:00Z") }), null); // 90 min late: skipped
});

test("morning sloka once per local day in its window", () => {
  const s = settingsWith({ morning: { enabled: true, time: "07:00" } });
  assert.equal(morningDue({ settings: s, state: {}, now: at("10:30") }), null); // 06:30 local
  assert.deepEqual(morningDue({ settings: s, state: {}, now: at("11:10") }), { date: "2027-06-15" }); // 07:10 local
  assert.equal(morningDue({ settings: s, state: { lastMorningDate: "2027-06-15" }, now: at("11:10") }), null);
  assert.equal(morningDue({ settings: s, state: {}, now: at("15:00") }), null); // 11:00, window over
});

test("generation interval, pause and retry backoff", () => {
  const s = settingsWith({ generation: { enabled: true, intervalHours: 6 } });
  assert.equal(generationDue({ settings: s, state: {}, now: at("14:00") }), true);
  const state = { lastGeneratedAt: at("08:00").toISOString() };
  assert.equal(generationDue({ settings: s, state, now: at("13:00") }), false);
  assert.equal(generationDue({ settings: s, state, now: at("14:00") }), true);
  assert.equal(generationDue({ settings: settingsWith({ generation: { enabled: true, paused: true } }), state: {}, now: at("14:00") }), false);
  const retry = { lastGeneratedAt: at("00:00").toISOString(), nextRetryAt: at("15:00").toISOString() };
  assert.equal(generationDue({ settings: s, state: retry, now: at("14:00") }), false);
  assert.equal(nextGenerationAt({ settings: s, state: retry }).toISOString(), at("15:00").toISOString());
  assert.deepEqual([1, 2, 3, 10].map(retryDelayMs), [15, 30, 60, 360].map((m) => m * 60_000));
});

test("morning sloka: exactly one per day for a year of 5-minute ticks, across daylight saving", () => {
  const s = settingsWith({ morning: { enabled: true, time: "06:30" } });
  const state = {};
  const sent = [];
  for (let t = Date.parse("2027-01-01T05:00:00Z"); t < Date.parse("2028-01-01T05:00:00Z"); t += 5 * 60_000) {
    const due = morningDue({ settings: s, state, now: new Date(t) });
    if (due) {
      state.lastMorningDate = due.date;
      const local = new Intl.DateTimeFormat("en-CA", { timeZone: s.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));
      sent.push([due.date, local]);
    }
  }
  assert.equal(sent.length, 365);
  assert.equal(new Set(sent.map((x) => x[0])).size, 365);
  assert.ok(sent.every(([, local]) => local === "06:30"), "always at 06:30 local, summer and winter");
});

test("morning sloka follows a time zone change (travel)", () => {
  const s = settingsWith({ morning: { enabled: true, time: "07:00" } });
  s.timezone = "Asia/Kolkata"; // 07:00 IST = 01:30 UTC
  assert.deepEqual(morningDue({ settings: s, state: {}, now: new Date("2027-06-15T01:35:00Z") }), { date: "2027-06-15" });
  assert.equal(morningDue({ settings: s, state: {}, now: new Date("2027-06-15T01:00:00Z") }), null);
});
