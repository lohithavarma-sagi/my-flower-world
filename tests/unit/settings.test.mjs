import test from "node:test";
import assert from "node:assert/strict";
import { defaultSettings, mergeSettings, withDefaults } from "../../backend/src/lib/settings.js";

test("merges valid partial updates", () => {
  const s = mergeSettings(defaultSettings(), { reminders: { enabled: true, intervalHours: 4 }, mantra: { text: "ॐ नमः शिवाय\n  Om", font: "greatvibes" } });
  assert.equal(s.reminders.enabled, true);
  assert.equal(s.reminders.quietStart, "22:00");
  assert.equal(s.mantra.text, "ॐ नमः शिवाय\n  Om"); // kept exactly
  assert.equal(s.mantra.font, "greatvibes");
});

test("rejects invalid values", () => {
  const d = defaultSettings();
  const bad = [
    { reminders: { intervalHours: 0 } },
    { reminders: { intervalHours: 2.5 } },
    { reminders: { quietStart: "25:00" } },
    { generation: { intervalHours: 8 } },
    { generation: { enabled: "yes" } },
    { mantra: { text: "x".repeat(601) } },
    { mantra: { font: "comic-sans" } },
    { mantra: { color: "red" } },
    { mantra: { size: 200 } },
    { timezone: "Mars/Olympus" },
    "nope",
  ];
  for (const patch of bad) assert.throws(() => mergeSettings(d, patch), { status: 400 }, JSON.stringify(patch));
});

test("withDefaults fills new fields", () => {
  const s = withDefaults({ reminders: { enabled: true } });
  assert.equal(s.reminders.intervalHours, 4);
  assert.equal(s.generation.intervalHours, 24);
});
