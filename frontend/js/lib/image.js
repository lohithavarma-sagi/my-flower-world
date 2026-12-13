// Image helpers: validate + resize uploads, extract a colour palette, and
// save/share bouquet images (SVG bouquets are converted to PNG first).
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif"];
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export function validateUpload(file) {
  if (!file) return "No file selected.";
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name))
    return `${file.name} is not an image.`;
  if (file.type && !ACCEPTED.includes(file.type) && !file.type.startsWith("image/"))
    return `${file.name}: unsupported image type.`;
  if (file.size > MAX_SOURCE_BYTES) return `${file.name} is larger than 25 MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  return null;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("This image could not be read. Try a JPEG or PNG."));
    img.src = src;
  });
}

// Resize to fit maxSide and re-encode as JPEG. Returns { base64, contentType, width, height, palette }.
export async function prepareImage(file, maxSide = 1024) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const palette = extractPalette(g, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    return { base64: dataUrl.split(",")[1], contentType: "image/jpeg", width: w, height: h, palette };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Coarse colour quantisation: 4 bits per channel buckets, most common first,
// skipping near-duplicates. Good enough to describe a bouquet's palette.
export function extractPalette(g, w, h, count = 6) {
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 6000)));
  const data = g.getImageData(0, 0, w, h).data;
  const buckets = new Map();
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const r = data[i], gg = data[i + 1], b = data[i + 2];
      const key = ((r >> 4) << 8) | ((gg >> 4) << 4) | (b >> 4);
      const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += r; e.g += gg; e.b += b;
      buckets.set(key, e);
    }
  }
  const sorted = [...buckets.values()].sort((a, b) => b.n - a.n);
  const out = [];
  for (const e of sorted) {
    const c = [e.r / e.n, e.g / e.n, e.b / e.n];
    if (out.some((o) => Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) < 40)) continue;
    out.push(c);
    if (out.length >= count) break;
  }
  return out.map((c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""));
}

async function svgToPng(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 768;
    canvas.height = img.naturalHeight || 1024;
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((res) => canvas.toBlob(res, "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Saves a bouquet image. On iPhone the share sheet offers "Save Image" to Photos.
export async function downloadBouquet(bouquet) {
  const res = await fetch(bouquet.imageUrl);
  if (!res.ok) throw new Error("Couldn't load the image to download.");
  let blob = await res.blob();
  if (blob.type.includes("svg")) blob = await svgToPng(blob);
  const filename = `${bouquet.name.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "bouquet"}.png`;
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ files: [file], title: bouquet.name });
      return "shared";
    } catch (err) {
      if (err.name === "AbortError") return "cancelled";
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  return "downloaded";
}
