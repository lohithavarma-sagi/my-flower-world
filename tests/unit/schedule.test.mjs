import test from "node:test";
import assert from "node:assert/strict";
import { isQuietHours, reminderDue, morningDue, generationDue, retryDelayMs, nextGenerationAt } from "../../backend/src/lib/schedule.js";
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

test("reminder every 4 hours, skipped during quiet hours", () => {
  const s = settingsWith({ reminders: { enabled: true, intervalHours: 4 } });
  assert.equal(reminderDue({ settings: s, state: {}, now: at("14:00") }), true);
  const state = { lastReminderAt: at("14:00").toISOString() };
  assert.equal(reminderDue({ settings: s, state, now: at("16:00") }), false);
  assert.equal(reminderDue({ settings: s, state, now: at("17:55") }), true); // within tick slack
  assert.equal(reminderDue({ settings: s, state: {}, now: at("03:00") }), false); // quiet
  assert.equal(reminderDue({ settings: settingsWith({}), state: {}, now: at("14:00") }), false); // disabled
});

test("morning sloka once per local day in its window", () => {
  const s = settingsWith({ morning: { enabled: true, time: "07:00" } });
  assert.equal(morningDue({ settings: s, state: {}, now: at("10:30") }), false); // 06:30 local
  assert.equal(morningDue({ settings: s, state: {}, now: at("11:10") }), true); // 07:10 local
  assert.equal(morningDue({ settings: s, state: { lastMorningDate: "2027-06-15" }, now: at("11:10") }), false);
  assert.equal(morningDue({ settings: s, state: {}, now: at("15:00") }), false); // 11:00, window over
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
