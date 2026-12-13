// Captures iPhone-sized screenshots of each screen into docs/screenshots/.
// Usage: start the app (npm run dev, with some bouquets), then
//   node scripts/screenshots.mjs [baseUrl]
import { webkit, devices } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = process.argv[2] || "http://127.0.0.1:5173";
await mkdir("docs/screenshots", { recursive: true });
const browser = await webkit.launch();
const ctx = await browser.newContext({ ...devices["iPhone 14"] });
const page = await ctx.newPage();
const shot = async (name) => {
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
  console.log("saved", name);
};
await page.goto(`${base}/#/`);
await page.locator(".verse-card").waitFor();
await shot("1-sloka");
await page.locator(".home").click();
await page.locator(".bouquet-hero img, .bouquet-empty").first().waitFor();
await shot("2-bouquet");
await page.getByRole("button", { name: "Finish" }).click();
await shot("3-finish");
await page.goto(`${base}/#/jai`);
await shot("4-jai-shree-ram");
await page.locator(".jai").click();
await shot("5-hare-krishna");
for (const [i, tab] of ["mantra", "reminders", "inspiration", "collection", "settings"].entries()) {
  await page.goto(`${base}/#/${tab}`);
  await page.locator(".page-head h1").waitFor();
  await shot(`${6 + i}-${tab}`);
}
await browser.close();
