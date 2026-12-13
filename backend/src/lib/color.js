// Small colour helpers used for palettes, mock analysis and colour filters.
export function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}

export function hexToHsl(hex) {
  let [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

// Coarse family name used by the Collection colour filter.
export const COLOR_FAMILIES = ["white", "blush", "pink", "red", "peach", "yellow", "green", "blue", "lavender", "purple", "neutral"];

export function colorFamily(hex) {
  const [h, s, l] = hexToHsl(hex);
  if (l > 0.9 || (s < 0.12 && l > 0.75)) return "white";
  if (s < 0.15) return "neutral";
  if (h >= 330 || h < 12) return l > 0.75 ? "blush" : l < 0.45 ? "red" : "pink";
  if (h < 40) return l > 0.7 ? "peach" : s > 0.5 && l < 0.5 ? "red" : "peach";
  if (h < 68) return "yellow";
  if (h < 170) return "green";
  if (h < 250) return "blue";
  if (h < 290) return "lavender";
  return l > 0.72 ? "blush" : "purple";
}

export function colorDistance(a, b) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}
