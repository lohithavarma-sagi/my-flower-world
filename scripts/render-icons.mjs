// Renders PNG app icons from assets/icon.svg with headless Chromium.
// iOS's apple-touch-icon must be opaque (iOS rounds the corners itself).
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const svg = readFileSync(new URL("../assets/icon.svg", import.meta.url), "utf8");
const square = svg.replace('rx="112"', 'rx="0"');
const targets = [
  { file: "frontend/icons/icon-192.png", size: 192, src: svg },
  { file: "frontend/icons/icon-512.png", size: 512, src: square },
  { file: "frontend/icons/apple-touch-icon.png", size: 180, src: square },
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;background:${t.src === svg ? "transparent" : "#121014"}">${t.src.replace("<svg ", `<svg width="${t.size}" height="${t.size}" `)}</body></html>`);
  await page.screenshot({ path: t.file, omitBackground: t.src === svg });
  console.log("wrote", t.file);
}
await browser.close();
