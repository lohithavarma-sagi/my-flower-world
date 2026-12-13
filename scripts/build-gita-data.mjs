// Builds frontend/data/gita-verses.json: a curated set of uplifting verses.
//
// Source: vedicscriptures.github.io (data from the Gita Supersite, IIT Kanpur).
//   - Sanskrit (Devanagari) and IAST transliteration from the Gita Supersite.
//   - English meaning: Shri Purohit Swami (1935), chosen because it is in the
//     public domain in most countries and reads gracefully. One translator is
//     used for every verse so the voice stays consistent.
//
// Usage: node scripts/build-gita-data.mjs
import { writeFile } from "node:fs/promises";

// Chapter.verse -> theme. Every verse was chosen for an uplifting message.
const CURATED = {
  "2.14": "courage", "2.20": "hope", "2.23": "hope", "2.38": "peace",
  "2.40": "hope", "2.47": "self-discipline", "2.48": "peace", "2.50": "wisdom",
  "2.55": "peace", "2.56": "peace", "2.64": "self-discipline", "2.65": "peace",
  "2.70": "peace", "2.71": "peace", "3.19": "self-discipline", "3.21": "kindness",
  "4.7": "hope", "4.8": "hope", "4.10": "devotion",
  "4.11": "devotion", "4.38": "wisdom", "4.39": "wisdom", "5.7": "kindness",
  "5.10": "peace", "5.18": "kindness", "5.21": "peace", "5.25": "kindness",
  "5.29": "peace", "6.5": "courage", "6.17": "self-discipline",
  "6.19": "peace", "6.26": "self-discipline", "6.29": "wisdom", "6.30": "devotion",
  "6.32": "kindness", "6.35": "self-discipline", "6.40": "hope", "6.47": "devotion",
  "7.19": "wisdom", "9.22": "devotion", "9.26": "devotion",
  "9.27": "devotion", "9.29": "devotion", "9.31": "hope", "9.34": "devotion",
  "10.8": "wisdom", "10.9": "devotion", "10.10": "wisdom", "10.11": "kindness",
  "10.20": "wisdom", "10.41": "wisdom", "12.8": "devotion", "12.13": "kindness",
  "12.14": "devotion", "12.15": "peace", "12.20": "devotion",
  "16.3": "kindness",
  "17.14": "self-discipline", "17.15": "kindness", "17.16": "peace", "18.46": "devotion",
  "18.54": "peace", "18.62": "peace", "18.65": "devotion", "18.66": "hope",
  "18.78": "hope",
};

const clean = (s) => (s || "").trim();
// Drop the trailing "||2-47||" verse marker and the leading "2.47 " number.
const stripMarker = (s) => clean(s).replace(/\s*\|\|\s*[\d\-–.]+\s*\|\|\s*$/u, "").replace(/\s*॥\s*[\d०-९\-–.]+\s*॥\s*$/u, "").replace(/\s*\|\|[२-९०-९\d\-.]+\|\|\s*$/u, "");
const stripNumber = (s) =>
  clean(s)
    .replace(/^\d+\.\d+(\.)?\s*/, "")
    .replace(/^"?\s*Lord Shri Krishna (replied|continued|said):\s*/i, "")
    .replace(/^"|"$/g, "")
    .replace(/[;,]\s*$/, ".")
    .trim();
const tidyTranslit = (s) =>
  stripMarker(s)
    .replace(/\.a/g, "'")            // avagraha is encoded as ".a"
    .replace(/ \.(\n|$)/g, " |$1")    // single danda is encoded as " ."
    .replace(/\s+\|\s*$/, "");

async function fetchVerse(ch, v) {
  const url = `https://vedicscriptures.github.io/slok/${ch}/${v}/`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url);
    if (res.ok) return res.json();
    await new Promise((r) => setTimeout(r, 500 * attempt));
  }
  throw new Error(`Failed to fetch ${url}`);
}

const verses = [];
for (const [ref, theme] of Object.entries(CURATED)) {
  const [ch, v] = ref.split(".").map(Number);
  const d = await fetchVerse(ch, v);
  const meaning = stripNumber(d.purohit?.et);
  if (!meaning || /did not comment/i.test(meaning)) throw new Error(`No Purohit translation for ${ref}`);
  verses.push({
    id: `BG${ch}.${v}`,
    chapter: ch,
    verse: v,
    theme,
    sanskrit: stripMarker(d.slok).replace(/\s*\|\|[^|]*\|\|\s*$/u, "").replace(/\s*\|\s*$/gm, " ।").replace(/ \|\n/g, " ।\n").trim(),
    transliteration: tidyTranslit(d.transliteration).replace(/\s*\|\|[^|]*\|\|\s*$/u, "").trim(),
    meaning,
  });
  process.stdout.write(".");
}

const out = {
  source: {
    sanskrit: "Gita Supersite, IIT Kanpur (via vedicscriptures.github.io)",
    transliteration: "IAST, Gita Supersite, IIT Kanpur",
    translation: "Shri Purohit Swami, The Geeta (1935) — public domain",
  },
  count: verses.length,
  verses,
};
await writeFile(new URL("../frontend/data/gita-verses.json", import.meta.url), JSON.stringify(out, null, 2) + "\n", "utf8");
console.log(`\nWrote ${verses.length} verses.`);
