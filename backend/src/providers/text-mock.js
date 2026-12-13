// Offline text provider. It needs no API key: the aesthetic profile is built
// from the colour palettes the app extracts from each uploaded image, and
// bouquet concepts are composed from a florist's vocabulary. Useful for local
// development, tests, and as a free mode.
import { colorDistance, colorFamily, hexToHsl } from "../lib/color.js";

const FLOWERS_BY_FAMILY = {
  white: ["white garden roses", "lisianthus", "sweet peas", "anemones", "white ranunculus", "stock"],
  blush: ["blush peonies", "garden roses", "ranunculus", "sweet peas", "spray roses", "lisianthus"],
  pink: ["pink peonies", "tulips", "carnations", "ranunculus", "astilbe", "snapdragons"],
  red: ["red ranunculus", "dahlias", "garden roses", "anemones", "cosmos"],
  peach: ["peach garden roses", "ranunculus", "dahlias", "tulips", "ranunculus 'Butterfly'"],
  yellow: ["butter ranunculus", "tulips", "craspedia", "daffodils", "chamomile"],
  green: ["eucalyptus", "hellebores", "green trick dianthus", "viburnum", "bells of Ireland"],
  blue: ["delphinium", "hydrangea", "forget-me-nots", "scabiosa", "nigella"],
  lavender: ["lilac", "sweet peas", "lavender", "lisianthus", "scabiosa"],
  purple: ["lisianthus", "anemones", "tulips", "stock", "clematis"],
  neutral: ["dried pampas", "bunny tail grass", "strawflowers", "dusty miller"],
};
const FOLIAGE = ["silver dollar eucalyptus", "olive branches", "ruscus", "jasmine vine", "dusty miller", "italian ruscus", "pittosporum"];
const SHAPES = ["loose garden-style", "airy hand-tied", "compact dome", "asymmetric cascading", "tall and wild"];
const WRAPS = ["crinkled ivory paper with a silk ribbon", "sheer blush organza", "kraft paper and twine", "sage linen wrap", "translucent vellum with a satin bow"];
const TEXTURES = ["ruffled petals", "soft velvet", "airy sprays", "glossy leaves", "delicate tendrils"];
const MOODS = ["romantic", "soft", "dreamy", "serene", "elegant", "fresh", "joyful"];
const NAME_A = ["Blush", "Morning", "Velvet", "Petal", "Moonlit", "Garden", "Silk", "Rosewater", "Sage", "Ivory", "Lavender", "Honey", "Dawn", "Whisper", "Golden", "Meadow", "Pearl", "Twilight"];
const NAME_B = ["Reverie", "Serenade", "Promise", "Hymn", "Bloom", "Poem", "Dream", "Grace", "Waltz", "Sonnet", "Prayer", "Lullaby", "Blessing", "Garden", "Melody", "Glow", "Muse"];

const DEFAULT_PALETTE = [
  { hex: "#f4d3d9", name: "Blush" },
  { hex: "#fbf6ee", name: "Ivory" },
  { hex: "#c9b8dd", name: "Lavender" },
  { hex: "#a9b9a0", name: "Sage" },
  { hex: "#e8a7b5", name: "Rose" },
];

const FAMILY_NAMES = {
  white: "Ivory", blush: "Blush", pink: "Rose", red: "Garnet", peach: "Apricot", yellow: "Butter",
  green: "Sage", blue: "Mist Blue", lavender: "Lavender", purple: "Plum", neutral: "Linen",
};

export function seededRandom(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickOne = (rng, arr) => arr[Math.floor(rng() * arr.length)];
function pickMany(rng, arr, n) {
  const copy = [...new Set(arr)];
  const out = [];
  while (copy.length && out.length < n) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
  return out;
}

// Merge per-image palettes into one palette of distinct colours, most common first.
export function mergePalettes(palettes, max = 7) {
  const clusters = [];
  for (const pal of palettes) {
    for (const hex of pal || []) {
      const [, s, l] = hexToHsl(hex);
      if (l < 0.12) continue; // ignore near-black backgrounds
      const c = clusters.find((x) => colorDistance(x.hex, hex) < 48);
      if (c) c.count++;
      else clusters.push({ hex, count: 1, s });
    }
  }
  clusters.sort((a, b) => b.count - a.count || b.s - a.s);
  return clusters.slice(0, max).map((c) => ({ hex: c.hex, name: FAMILY_NAMES[colorFamily(c.hex)] }));
}

export function createMockText() {
  return {
    name: "mock",
    async analyzeAesthetic(images) {
      const palette = mergePalettes(images.map((i) => i.palette));
      const finalPalette = palette.length >= 3 ? palette : DEFAULT_PALETTE;
      const families = [...new Set(finalPalette.map((p) => colorFamily(p.hex)))];
      const rng = seededRandom(finalPalette.map((p) => p.hex).join(""));
      const flowers = [...new Set(families.flatMap((f) => (FLOWERS_BY_FAMILY[f] || []).slice(0, 3)))].slice(0, 10);
      if (flowers.length < 4) flowers.push(...FLOWERS_BY_FAMILY.blush.slice(0, 4 - flowers.length));
      return {
        summary:
          `A ${pickOne(rng, MOODS)}, ${pickOne(rng, MOODS)} style built around ` +
          `${finalPalette.slice(0, 3).map((p) => p.name.toLowerCase()).join(", ")} tones` +
          ` (estimated from the colours of ${images.length} images — connect an AI provider for a full analysis).`,
        flowers,
        combinations: [pickMany(rng, flowers, 3), pickMany(rng, flowers, 3)],
        palette: finalPalette,
        shapes: pickMany(rng, SHAPES, 2),
        wrapping: pickMany(rng, WRAPS, 2),
        foliage: pickMany(rng, FOLIAGE, 3),
        textures: pickMany(rng, TEXTURES, 3),
        mood: pickMany(rng, MOODS, 3),
        estimated: true,
      };
    },

    async createConcept({ profile, recent, seed }) {
      const rng = seededRandom(seed);
      const recentSets = recent.map((b) => new Set(b.flowers));
      // Try several candidates and keep the one least similar to recent bouquets.
      let best = null;
      for (let i = 0; i < 12; i++) {
        const flowers = pickMany(rng, profile.flowers, 3 + Math.floor(rng() * 3));
        const overlap = Math.max(0, ...recentSets.map((s) => jaccard(s, new Set(flowers))));
        if (!best || overlap < best.overlap) best = { flowers, overlap };
      }
      const palette = pickMany(rng, profile.palette, Math.min(5, profile.palette.length));
      const shape = pickOne(rng, profile.shapes?.length ? profile.shapes : SHAPES);
      const wrapping = pickOne(rng, profile.wrapping?.length ? profile.wrapping : WRAPS);
      const foliage = pickMany(rng, profile.foliage?.length ? profile.foliage : FOLIAGE, 2);
      const name = `${pickOne(rng, NAME_A)} ${pickOne(rng, NAME_B)}`;
      const flowerList = best.flowers.join(", ");
      return {
        name,
        flowers: best.flowers,
        description:
          `${/^[aeiou]/i.test(shape) ? "An" : "A"} ${shape} bouquet of ${flowerList}, softened with ${foliage.join(" and ")} and wrapped in ${wrapping}.`,
        palette,
        shape,
        wrapping,
        foliage,
        imagePrompt: `Editorial photograph of an original, ${shape} bouquet of ${flowerList} with ${foliage.join(", ")}, wrapped in ${wrapping}, palette ${palette.map((p) => p.name).join(", ")}, soft natural light, plain ivory background.`,
      };
    },
  };
}

function jaccard(a, b) {
  const inter = [...a].filter((x) => b.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union ? inter / union : 0;
}
