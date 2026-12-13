// Bouquet generation: concept (name, flowers, palette...) -> image -> saved record.
import { randomBytes } from "node:crypto";
import { colorFamily } from "../lib/color.js";

const RECENT_LIMIT = 15;

// Ids sort chronologically: base36 timestamp + random suffix.
export const newId = () => Date.now().toString(36).padStart(9, "0") + randomBytes(4).toString("hex");

export const DEFAULT_PROFILE = {
  summary: "A soft, romantic garden style in blush, ivory, lavender and sage (default — upload inspiration to personalise).",
  flowers: ["garden roses", "ranunculus", "sweet peas", "lisianthus", "peonies", "anemones", "scabiosa"],
  combinations: [["garden roses", "sweet peas", "lisianthus"]],
  palette: [
    { hex: "#f4d3d9", name: "Blush" },
    { hex: "#fbf6ee", name: "Ivory" },
    { hex: "#c9b8dd", name: "Lavender" },
    { hex: "#a9b9a0", name: "Sage" },
    { hex: "#e8a7b5", name: "Rose" },
  ],
  shapes: ["loose garden-style", "airy hand-tied"],
  wrapping: ["crinkled ivory paper with a silk ribbon"],
  foliage: ["silver dollar eucalyptus", "jasmine vine"],
  textures: ["ruffled petals", "airy sprays"],
  mood: ["romantic", "serene"],
  isDefault: true,
};

export async function listBouquets(store) {
  const items = await store.query("BOUQUET#");
  return items.reverse(); // newest first
}

function uniqueName(name, existing) {
  const taken = new Set(existing.map((b) => b.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (const suffix of ["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]) {
    const candidate = `${name} ${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${name} ${Date.now().toString(36).slice(-4)}`;
}

const cleanList = (arr, max) =>
  (Array.isArray(arr) ? arr : []).map((s) => String(s).trim()).filter(Boolean).slice(0, max);

function normaliseConcept(raw) {
  const palette = (Array.isArray(raw.palette) ? raw.palette : [])
    .filter((p) => p && /^#[0-9a-f]{6}$/i.test(p.hex))
    .slice(0, 8)
    .map((p) => ({ hex: p.hex.toLowerCase(), name: String(p.name || "").slice(0, 40) }));
  return {
    name: String(raw.name || "Untitled Bloom").trim().slice(0, 60),
    flowers: cleanList(raw.flowers, 8),
    description: String(raw.description || "").trim().slice(0, 600),
    palette,
    shape: String(raw.shape || "").slice(0, 80),
    wrapping: String(raw.wrapping || "").slice(0, 120),
    foliage: cleanList(raw.foliage, 5),
    imagePrompt: String(raw.imagePrompt || "").slice(0, 3000),
  };
}

async function pickReferences(ctx, count) {
  if (!count) return [];
  const inspo = await ctx.store.query("INSPO#");
  const chosen = inspo.sort(() => Math.random() - 0.5).slice(0, count);
  const refs = [];
  for (const item of chosen) {
    const blob = await ctx.blobs.get(item.imageKey);
    if (blob) refs.push({ buffer: blob.body, contentType: blob.contentType });
  }
  return refs;
}

export async function generateBouquet(ctx, { trigger = "manual" } = {}) {
  const { text, image } = await ctx.providers();
  const profileItem = await ctx.store.get("PROFILE");
  const profile = profileItem?.profile || DEFAULT_PROFILE;
  const existing = await listBouquets(ctx.store);
  const recent = existing.slice(0, RECENT_LIMIT).map((b) => ({ name: b.name, flowers: b.flowers }));
  const id = newId();

  const concept = normaliseConcept(await text.createConcept({ profile, recent, seed: id }));
  if (!concept.flowers.length) concept.flowers = profile.flowers.slice(0, 3);
  if (!concept.palette.length) concept.palette = profile.palette.slice(0, 5);
  concept.name = uniqueName(concept.name, existing);

  const references = image.name === "mock" ? [] : await pickReferences(ctx, ctx.config.referenceImagesPerGeneration);
  const img = await image.generate({ concept, references, seed: id });
  const imageKey = `bouquets/${id}.${img.ext}`;
  const imageUrl = await ctx.blobs.put(imageKey, img.buffer, img.contentType);

  const createdAt = new Date().toISOString();
  const bouquet = {
    sk: `BOUQUET#${id}`,
    id,
    name: concept.name,
    flowers: concept.flowers,
    description: concept.description,
    palette: concept.palette,
    colorFamilies: [...new Set(concept.palette.map((p) => colorFamily(p.hex)))],
    shape: concept.shape,
    wrapping: concept.wrapping,
    foliage: concept.foliage,
    imageKey,
    imageUrl,
    contentType: img.contentType,
    favourite: false,
    trigger,
    createdAt,
    providers: { text: text.name, image: image.name },
    basedOnDefaultProfile: Boolean(profile.isDefault),
  };
  await ctx.store.put(bouquet);
  return publicBouquet(bouquet);
}

export function publicBouquet(b) {
  const { sk: _sk, imageKey: _k, ...rest } = b;
  return rest;
}

export function searchBouquets(items, { q, favourite, color, sort } = {}) {
  let out = items;
  if (favourite === "true" || favourite === true) out = out.filter((b) => b.favourite);
  if (color) out = out.filter((b) => (b.colorFamilies || []).includes(color));
  if (q) {
    const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    out = out.filter((b) => {
      const hay = [b.name, b.description, ...(b.flowers || []), ...(b.palette || []).map((p) => p.name), b.wrapping]
        .join(" ")
        .toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }
  if (sort === "oldest") out = [...out].reverse();
  return out;
}
