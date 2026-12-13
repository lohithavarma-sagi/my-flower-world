import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verseForDay, RECENT_GUARD, localDateKey, toDevanagariDigits } from "../../frontend/js/lib/verse.js";
import { seededRandom } from "../../backend/src/providers/text-mock.js";

const data = JSON.parse(readFileSync(new URL("../../frontend/data/gita-verses.json", import.meta.url), "utf8"));
const day = (i) => localDateKey(new Date(2027, 0, 1 + i));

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

test("same verse all day, different verse the next day", () => {
  const rng = seededRandom("a");
  const a = verseForDay(data.verses, null, day(0), rng);
  const again = verseForDay(data.verses, a.state, day(0), rng);
  assert.equal(again.verse.id, a.verse.id);
  const next = verseForDay(data.verses, again.state, day(1), rng);
  assert.notEqual(next.verse.id, a.verse.id);
});

test("no repeats until every verse has been shown", () => {
  const rng = seededRandom("b");
  let state = null;
  const seen = new Set();
  for (let i = 0; i < data.verses.length; i++) {
    const r = verseForDay(data.verses, state, day(i), rng);
    assert.ok(!seen.has(r.verse.id), `repeat on day ${i}`);
    seen.add(r.verse.id);
    state = r.state;
  }
  assert.equal(seen.size, data.verses.length);
});

test("a new cycle never starts with a recently shown verse", () => {
  for (const seed of ["c", "d", "e", "f"]) {
    const rng = seededRandom(seed);
    let state = null;
    const shown = [];
    for (let i = 0; i < data.verses.length + RECENT_GUARD; i++) {
      const r = verseForDay(data.verses, state, day(i), rng);
      shown.push(r.verse.id);
      state = r.state;
    }
    const recentBeforeCycle = new Set(shown.slice(data.verses.length - RECENT_GUARD, data.verses.length));
    for (const id of shown.slice(data.verses.length)) assert.ok(!recentBeforeCycle.has(id));
  }
});

test("Devanagari digits", () => {
  assert.equal(toDevanagariDigits("2.47"), "२.४७");
});
