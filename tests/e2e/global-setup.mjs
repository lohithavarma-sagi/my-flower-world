// Clears the e2e data folder and creates 10 bouquet-coloured PNG fixtures.
import { rm, mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

const COLORS = [
  ["#f4d3d9", "#a9b9a0", "#fbf6ee"], ["#e8a7b5", "#fbf6ee", "#c9b8dd"], ["#f2c3a7", "#a9b9a0", "#fbf6ee"],
  ["#c9b8dd", "#f4d3d9", "#8fa58a"], ["#fbf6ee", "#e8a7b5", "#a9b9a0"], ["#f4d3d9", "#c9b8dd", "#7d9a86"],
  ["#e8a7b5", "#f2c3a7", "#b7c4ae"], ["#fbf6ee", "#c9b8dd", "#a9b9a0"], ["#f4d3d9", "#fbf6ee", "#8fa58a"],
  ["#d9a3b8", "#fbf6ee", "#a9b9a0"],
];

export default async function globalSetup() {
  await rm("test-results/e2e-data", { recursive: true, force: true });
  await mkdir("test-results/fixtures", { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 300, height: 400 } });
  for (const [i, [a, b, c]] of COLORS.entries()) {
    await page.setContent(`<body style="margin:0;height:400px;background:${c};display:grid;place-items:center">
      <div style="width:180px;height:180px;border-radius:50%;background:radial-gradient(${a} 40%, ${b})"></div></body>`);
    await page.screenshot({ path: `test-results/fixtures/pin-${i}.png` });
  }
  await browser.close();
}
