import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verseForDate, dayNumber, isDateKey, RECENT_GUARD, localDateKey, toDevanagariDigits } from "../../frontend/js/lib/verse.js";

const data = JSON.parse(readFileSync(new URL("../../frontend/data/gita-verses.json", import.meta.url), "utf8"));
const day = (i) => localDateKey(new Date(2027, 0, 1 + i));
// Date key for a day number counted from the 2026-01-01 epoch.
const keyFor = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

test("dataset: every verse has Sanskrit, transliteration, meaning, chapter and verse", () => {
  assert.ok(data.verses.length >= 60);
  const ids = new Set();
  for (const v of data.verses) {
    assert.match(v.sanskrit, /[ऀ-ॿ]/, `${v.id} sanskrit`);
    assert.ok(v.transliteration.length > 10, `${v.id} transliteration`);
    assert.ok(v.meaning.length > 20 && !/did not comment/i.test(v.meaning), `${v.id} meaning`);
    assert.ok(Number.isInteger(v.chapter) && Number.isInteger(v.verse));
    assert.ok(!ids.has(v.id), `duplicate ${v.id}`);
    ids.add(v.id);
  }
});

test("same verse all day on every device; a different verse the next day", () => {
  const a = verseForDate(data.verses, day(0));
  assert.equal(verseForDate(data.verses, day(0)).id, a.id);
  assert.equal(verseForDate(structuredClone(data.verses), day(0)).id, a.id, "independent of object identity");
  for (let i = 0; i < 400; i++) assert.notEqual(verseForDate(data.verses, day(i)).id, verseForDate(data.verses, day(i + 1)).id);
});

test("no repeats until every verse has been shown, in every cycle", () => {
  const n = data.verses.length;
  const start = dayNumber("2026-01-01");
  assert.equal(start, 0);
  for (let cycle = 0; cycle < 6; cycle++) {
    const seen = new Set();
    for (let i = 0; i < n; i++) seen.add(verseForDate(data.verses, keyFor(cycle * n + i)).id);
    assert.equal(seen.size, n, `cycle ${cycle}`);
  }
});

test("a new cycle never starts with a recently shown verse", () => {
  const n = data.verses.length;
  for (let cycle = 1; cycle < 8; cycle++) {
    const before = new Set();
    for (let i = n - RECENT_GUARD; i < n; i++) before.add(verseForDate(data.verses, keyFor((cycle - 1) * n + i)).id);
    for (let i = 0; i < RECENT_GUARD; i++) assert.ok(!before.has(verseForDate(data.verses, keyFor(cycle * n + i)).id), `cycle ${cycle} day ${i}`);
  }
});

test("order looks random, not the dataset order", () => {
  const firstWeek = Array.from({ length: 7 }, (_, i) => verseForDate(data.verses, day(i)).id);
  assert.notDeepEqual(firstWeek, data.verses.slice(0, 7).map((v) => v.id));
});

test("dates are calendar days: time zones and daylight saving can't shift them", () => {
  assert.equal(dayNumber("2026-03-08") - dayNumber("2026-03-07"), 1); // spring forward (Toronto)
  assert.equal(dayNumber("2026-11-01") - dayNumber("2026-10-31"), 1); // fall back
  assert.equal(dayNumber("2027-01-01"), 365);
  assert.ok(isDateKey("2026-12-14") && !isDateKey("2026-1-4") && !isDateKey("../x") && !isDateKey(undefined));
  assert.throws(() => verseForDate(data.verses, "nope"));
});

test("server copy of the verses matches the app's copy", async () => {
  const { default: server } = await import("../../backend/src/data/gita-verses.js");
  assert.deepEqual(server, data);
});

test("Devanagari digits", () => {
  assert.equal(toDevanagariDigits("2.47"), "२.४७");
});
