// What the two notifications say, built in one place so the scheduler, the
// "send a test" buttons and the tests all use the same text.
//
// iOS draws notifications itself: app icon, bold title, a few lines of body.
// Colours and fonts can't be changed by any app, so the care goes into the
// words, the flower emoji and the floral app icon.
import gita from "../data/gita-verses.js";
import { verseForDate } from "../../../frontend/js/lib/verse.js";

const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function preview(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).replace(/[,;:.\s]+$/, "") + "…";
}

export function verseOfDay(dateKey) {
  return verseForDate(gita.verses, dateKey);
}

// Morning sloka: the day's verse, with its first Sanskrit line and the start
// of its meaning. Tapping opens /#/sloka/<date>, the full verse for that day.
export function morningPayload(dateKey) {
  const v = verseOfDay(dateKey);
  const firstLine = v.sanskrit.split("\n")[0].trim();
  return {
    kind: "morning",
    title: `🌸 Today's sloka · ${capitalise(v.theme)}`,
    body: `${firstLine}\n${preview(v.meaning, 110)} · Gita ${v.chapter}.${v.verse}`,
    url: `/#/sloka/${dateKey}`,
    tag: `sloka-${dateKey}`,
    verseId: v.id,
    date: dateKey,
  };
}

// Jai Shree Ram: just the words. No tap needed; if tapped it opens the
// Jai Shree Ram / Hare Krishna moment.
export function jaiPayload(slotKey = "") {
  return {
    kind: "jai",
    title: "Jai Shree Ram",
    body: "",
    url: "/#/jai",
    tag: slotKey ? `jai-${slotKey}` : "jai-shree-ram",
  };
}

// Web Push delivery options. `topic` lets the push service replace an
// undelivered copy instead of stacking duplicates (Apple and Google honour it).
export const DELIVERY = {
  morning: { ttl: 6 * 3600, urgency: "high", topic: "morning-sloka" },
  jai: { ttl: 45 * 60, urgency: "high", topic: "jai-shree-ram" },
  bouquet: { ttl: 12 * 3600, urgency: "normal", topic: "bouquet-ready" },
  test: { ttl: 10 * 60, urgency: "high" },
};
