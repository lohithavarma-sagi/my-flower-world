// Daily verse selection.
// - One verse per local calendar day; the same verse all day.
// - Random order without repeats: verses are dealt from a shuffled deck. When
//   the deck runs out a new one is shuffled, and the verses shown in the last
//   RECENT_GUARD days are kept away from the start of the new deck.
// Pure functions: state in, state out (persisted by the caller).
export const RECENT_GUARD = 14;
const HISTORY_LIMIT = 400;

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shuffle(ids, rng) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newDeck(ids, recentIds, rng) {
  const recent = new Set(recentIds);
  const fresh = shuffle(ids.filter((id) => !recent.has(id)), rng);
  const later = shuffle(ids.filter((id) => recent.has(id)), rng);
  return [...fresh, ...later];
}

export function emptyVerseState() {
  return { deck: [], history: [] };
}

// Returns { verse, state }. `state` is a new object; the input is not mutated.
export function verseForDay(verses, prevState, dateKey, rng = Math.random) {
  if (!verses.length) throw new Error("No verses available");
  const state = {
    deck: [...(prevState?.deck || [])],
    history: [...(prevState?.history || [])],
  };
  const byId = new Map(verses.map((v) => [v.id, v]));

  const today = state.history.find((h) => h.date === dateKey);
  if (today && byId.has(today.id)) return { verse: byId.get(today.id), state };

  // Drop ids that no longer exist (dataset updated).
  state.deck = state.deck.filter((id) => byId.has(id));
  if (!state.deck.length) {
    const recentIds = state.history.slice(-RECENT_GUARD).map((h) => h.id);
    state.deck = newDeck(verses.map((v) => v.id), recentIds, rng);
  }
  const id = state.deck.shift();
  state.history.push({ date: dateKey, id });
  if (state.history.length > HISTORY_LIMIT) state.history = state.history.slice(-HISTORY_LIMIT);
  return { verse: byId.get(id), state };
}

// Convert an Arabic numeral string to Devanagari digits (2.47 -> २.४७).
export function toDevanagariDigits(s) {
  return String(s).replace(/\d/g, (d) => "०१२३४५६७८९"[Number(d)]);
}
