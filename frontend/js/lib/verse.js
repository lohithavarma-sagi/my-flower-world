// Daily verse selection, shared by the app and the server.
// - One verse per local calendar day; the same verse all day, on every device.
// - The server can work out a day's verse too, so the morning notification
//   shows the exact sloka the app opens to.
// - Random order without repeats: the verses are dealt from a shuffled deck,
//   one per day. When a deck runs out the next one is shuffled, and the verses
//   shown in the last RECENT_GUARD days of a deck never open the next deck.
// - Deterministic: the order comes from a seeded shuffle, so the same date
//   always gives the same verse. No state to store or sync.
export const RECENT_GUARD = 14;
const EPOCH = Date.UTC(2026, 0, 1); // decks are counted from 1 January 2026
const DAY = 86_400_000;

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isDateKey(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

// Whole days between the epoch and a YYYY-MM-DD date (calendar days, so time
// zones and daylight saving never shift it).
export function dayNumber(dateKey) {
  return Math.round((Date.parse(`${dateKey}T00:00:00Z`) - EPOCH) / DAY);
}

// Small, fast seeded PRNG (mulberry32).
function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function shuffle(ids, rng) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// A shuffled deck with the recently shown ids moved to the end.
export function newDeck(ids, recentIds, rng) {
  const recent = new Set(recentIds);
  const fresh = shuffle(ids.filter((id) => !recent.has(id)), rng);
  const later = shuffle(ids.filter((id) => recent.has(id)), rng);
  return [...fresh, ...later];
}

const deckCache = new Map();

// Deck number `n` (n >= 0) for this set of verses. Each deck depends on the
// one before it (for the recent-verse guard), so decks are built in order and
// cached.
function deck(ids, n) {
  const key = hashString(ids.join(","));
  let decks = deckCache.get(key);
  if (!decks) deckCache.set(key, (decks = []));
  while (decks.length <= n) {
    const i = decks.length;
    const rng = seededRng(key ^ Math.imul(i + 1, 0x9e3779b1));
    const recent = i === 0 ? [] : decks[i - 1].slice(-RECENT_GUARD);
    decks.push(newDeck(ids, recent, rng));
  }
  return decks[n];
}

// The verse for a calendar date (YYYY-MM-DD).
export function verseForDate(verses, dateKey) {
  if (!verses.length) throw new Error("No verses available");
  if (!isDateKey(dateKey)) throw new Error(`Invalid date: ${dateKey}`);
  const ids = verses.map((v) => v.id);
  const n = ids.length;
  const day = dayNumber(dateKey);
  // Dates before the epoch (only if a device clock is wrong) reuse the decks in reverse.
  const d = day >= 0 ? day : -day - 1;
  const id = deck(ids, Math.floor(d / n))[d % n];
  return verses.find((v) => v.id === id);
}

// Convert an Arabic numeral string to Devanagari digits (2.47 -> २.४७).
export function toDevanagariDigits(s) {
  return String(s).replace(/\d/g, (d) => "०१२३४५६७८९"[Number(d)]);
}
