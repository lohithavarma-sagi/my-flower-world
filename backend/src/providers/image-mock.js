// Offline image provider: paints an original bouquet illustration as SVG from
// the concept (flowers, palette, wrapping). No API key, no cost, deterministic
// per bouquet. Real photographic images come from the OpenAI provider.
import { hexToHsl, hslToHex } from "../lib/color.js";
import { seededRandom } from "./text-mock.js";

const W = 768;
const H = 1024;

function shade(hex, dl) {
  const [h, s, l] = hexToHsl(hex);
  return hslToHex(h, s, Math.max(0, Math.min(1, l + dl)));
}

function kindOf(name) {
  const n = name.toLowerCase();
  if (/(delphinium|snapdragon|lilac|stock|lavender|astilbe|larkspur|veronica|bells)/.test(n)) return "spike";
  if (/(hydrangea|viburnum|baby|gypsophila|wax)/.test(n)) return "cluster";
  if (/(anemone|cosmos|scabiosa|hellebore|nigella|clematis|chamomile|daisy|poppy)/.test(n)) return "open";
  if (/(tulip|calla|lisianthus)/.test(n)) return "cup";
  if (/(eucalyptus|ruscus|olive|fern|pittosporum|dusty|grass|pampas)/.test(n)) return "leafy";
  return "layered"; // roses, peonies, ranunculus, carnations, dahlias...
}

function layered(x, y, r, color, rng) {
  let out = "";
  const rings = 5;
  for (let i = 0; i < rings; i++) {
    const rr = r * (1 - i / (rings + 0.6));
    const petals = 9 - i;
    const c = shade(color, -0.1 + i * 0.045);
    const rot = rng() * 360;
    for (let p = 0; p < petals; p++) {
      const a = (rot + (p * 360) / petals) * (Math.PI / 180);
      const px = x + Math.cos(a) * rr * 0.42;
      const py = y + Math.sin(a) * rr * 0.42;
      out += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(rr * 0.58).toFixed(1)}" ry="${(rr * 0.46).toFixed(1)}" transform="rotate(${((a * 180) / Math.PI).toFixed(0)} ${px.toFixed(1)} ${py.toFixed(1)})" fill="${c}" stroke="${shade(color, -0.18)}" stroke-opacity=".25" stroke-width="1"/>`;
    }
  }
  out += `<circle cx="${x}" cy="${y}" r="${(r * 0.16).toFixed(1)}" fill="${shade(color, -0.2)}"/>`;
  return out;
}

function openFlower(x, y, r, color, rng) {
  let out = "";
  const petals = 5 + Math.floor(rng() * 3);
  const rot = rng() * 360;
  for (let p = 0; p < petals; p++) {
    const a = (rot + (p * 360) / petals) * (Math.PI / 180);
    const px = x + Math.cos(a) * r * 0.5;
    const py = y + Math.sin(a) * r * 0.5;
    out += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(r * 0.55).toFixed(1)}" ry="${(r * 0.38).toFixed(1)}" transform="rotate(${((a * 180) / Math.PI).toFixed(0)} ${px.toFixed(1)} ${py.toFixed(1)})" fill="${color}" stroke="${shade(color, -0.2)}" stroke-opacity=".3"/>`;
  }
  out += `<circle cx="${x}" cy="${y}" r="${(r * 0.24).toFixed(1)}" fill="#3b3346"/>`;
  for (let i = 0; i < 10; i++) {
    const a = rng() * Math.PI * 2;
    out += `<circle cx="${(x + Math.cos(a) * r * 0.3).toFixed(1)}" cy="${(y + Math.sin(a) * r * 0.3).toFixed(1)}" r="2" fill="#5a4b63"/>`;
  }
  return out;
}

function cup(x, y, r, color) {
  return (
    `<path d="M${x - r * 0.6},${y - r * 0.2} Q${x - r * 0.7},${y + r * 0.8} ${x},${y + r * 0.85} Q${x + r * 0.7},${y + r * 0.8} ${x + r * 0.6},${y - r * 0.2} Q${x + r * 0.3},${y - r * 0.9} ${x},${y - r * 0.3} Q${x - r * 0.3},${y - r * 0.9} ${x - r * 0.6},${y - r * 0.2}Z" fill="${color}" stroke="${shade(color, -0.2)}" stroke-opacity=".35"/>` +
    `<path d="M${x},${y - r * 0.3} Q${x - r * 0.1},${y + r * 0.4} ${x},${y + r * 0.85}" stroke="${shade(color, -0.12)}" fill="none" opacity=".5"/>`
  );
}

function spike(x, y, r, color, rng) {
  let out = "";
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const cx = x + Math.sin(t * 3) * 4;
    const cy = y - r * 1.4 + t * r * 2;
    const rr = r * (0.18 + t * 0.14);
    out += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rr.toFixed(1)}" fill="${shade(color, (rng() - 0.5) * 0.12)}"/>`;
    out += `<circle cx="${(cx + rr * 0.9).toFixed(1)}" cy="${(cy + 3).toFixed(1)}" r="${(rr * 0.8).toFixed(1)}" fill="${shade(color, 0.05)}"/>`;
  }
  return out;
}

function cluster(x, y, r, color, rng) {
  let out = "";
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * r * 0.85;
    const cx = x + Math.cos(a) * d;
    const cy = y + Math.sin(a) * d;
    const c = shade(color, (rng() - 0.5) * 0.14);
    for (let p = 0; p < 4; p++) {
      const pa = (p * Math.PI) / 2 + a;
      out += `<circle cx="${(cx + Math.cos(pa) * 5).toFixed(1)}" cy="${(cy + Math.sin(pa) * 5).toFixed(1)}" r="5" fill="${c}"/>`;
    }
  }
  return out;
}

function leaf(x, y, len, angle, color, round) {
  const rx = round ? len * 0.32 : len * 0.5;
  const ry = round ? len * 0.32 : len * 0.16;
  return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${angle.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${color}" opacity=".92"/>`;
}

export function renderBouquetSvg(concept, seed) {
  const rng = seededRandom(seed);
  const palette = concept.palette?.length ? concept.palette.map((p) => p.hex) : ["#f4d3d9", "#fbf6ee", "#c9b8dd"];
  const flowerColors = palette.filter((h) => hexToHsl(h)[2] > 0.25);
  const greens = ["#8fa58a", "#a9b9a0", "#7d9a86", "#b7c4ae"];
  const paper = /kraft/i.test(concept.wrapping || "") ? "#d9bf9f" : /sage/i.test(concept.wrapping || "") ? "#c9d3bf" : /blush|pink/i.test(concept.wrapping || "") ? "#f3dde1" : "#f6efe4";
  const ribbon = palette.find((h) => hexToHsl(h)[1] > 0.25) || "#e8a7b5";
  const cx = W / 2;
  const top = 250;

  let stems = "";
  for (let i = 0; i < 14; i++) {
    const sx = cx - 70 + rng() * 140;
    stems += `<path d="M${sx.toFixed(0)},${(top + 120).toFixed(0)} L${(cx - 10 + rng() * 20).toFixed(0)},${H - 90}" stroke="#7e9474" stroke-width="5" stroke-linecap="round"/>`;
  }

  let foliage = "";
  for (let i = 0; i < 34; i++) {
    const a = Math.PI + rng() * Math.PI;
    const d = 150 + rng() * 140;
    const x = cx + Math.cos(a) * d * 1.05;
    const y = top + 150 + Math.sin(a) * d * 0.95;
    foliage += leaf(x, y, 40 + rng() * 40, (a * 180) / Math.PI + 90, pickColor(rng, greens), rng() > 0.55);
  }

  const kinds = (concept.flowers || ["garden roses"]).map(kindOf);
  let blooms = "";
  const spots = [];
  for (let i = 0; i < 17; i++) {
    const a = Math.PI + 0.1 + rng() * (Math.PI - 0.2);
    const d = rng() * 175;
    spots.push({ x: cx + Math.cos(a) * d * 1.15, y: top + 170 + Math.sin(a) * d * 0.85 - (rng() * 30) });
  }
  spots.sort((p, q) => p.y - q.y);
  spots.forEach((s, i) => {
    const kind = kinds[i % kinds.length];
    const color = flowerColors[i % Math.max(1, flowerColors.length)] || "#f4d3d9";
    const r = 38 + rng() * 26;
    if (kind === "spike") blooms += spike(s.x, s.y - 10, r, color, rng);
    else if (kind === "cluster") blooms += cluster(s.x, s.y, r * 1.1, color, rng);
    else if (kind === "open") blooms += openFlower(s.x, s.y, r, color, rng);
    else if (kind === "cup") blooms += cup(s.x, s.y, r * 0.9, color);
    else if (kind === "leafy") blooms += leaf(s.x, s.y, r * 1.4, rng() * 180, pickColor(rng, greens), true);
    else blooms += layered(s.x, s.y, r, color, rng);
  });

  const wrap =
    `<path d="M${cx - 230},${top + 210} L${cx},${H - 70} L${cx + 230},${top + 210} Q${cx},${top + 300} ${cx - 230},${top + 210}Z" fill="${paper}" stroke="${shade(paper, -0.12)}" stroke-width="2"/>` +
    `<path d="M${cx - 230},${top + 210} L${cx - 40},${H - 110}" stroke="${shade(paper, -0.08)}" stroke-width="2" opacity=".7"/>` +
    `<path d="M${cx + 230},${top + 210} L${cx + 40},${H - 110}" stroke="${shade(paper, -0.08)}" stroke-width="2" opacity=".7"/>` +
    `<path d="M${cx - 130},${top + 265} L${cx},${H - 70} L${cx + 130},${top + 265}" fill="${shade(paper, 0.03)}" opacity=".85"/>`;
  const bowY = H - 250;
  const bow =
    `<path d="M${cx},${bowY} q-70,-50 -90,0 q20,45 90,0Z" fill="${ribbon}"/>` +
    `<path d="M${cx},${bowY} q70,-50 90,0 q-20,45 -90,0Z" fill="${shade(ribbon, -0.05)}"/>` +
    `<path d="M${cx - 6},${bowY} q-30,80 -55,140" stroke="${ribbon}" stroke-width="12" fill="none" stroke-linecap="round"/>` +
    `<path d="M${cx + 6},${bowY} q25,80 50,135" stroke="${shade(ribbon, -0.05)}" stroke-width="12" fill="none" stroke-linecap="round"/>` +
    `<circle cx="${cx}" cy="${bowY}" r="14" fill="${shade(ribbon, -0.1)}"/>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
<radialGradient id="bg" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#fffaf4"/><stop offset="1" stop-color="#f1e6ea"/></radialGradient>
<filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#6b5560" flood-opacity=".18"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<g filter="url(#soft)">${stems}${foliage}${blooms}${wrap}${bow}</g>
</svg>`;
}

function pickColor(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function createMockImage() {
  return {
    name: "mock",
    async generate({ concept, seed }) {
      return { buffer: Buffer.from(renderBouquetSvg(concept, seed), "utf8"), contentType: "image/svg+xml", ext: "svg" };
    },
  };
}
