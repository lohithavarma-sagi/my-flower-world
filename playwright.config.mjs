// End-to-end tests: desktop Chrome and iPhone 14 (WebKit, Safari's engine).
// A fresh local server with offline providers and an empty data folder is used.
import { defineConfig, devices } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";

// Reuse the VAPID keys from .env (if present) so the push test can run.
const env = existsSync(".env") ? Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/).map((l) => /^([A-Z_]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]])) : {};

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.mjs",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:5199", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    // Full Chromium (not the lightweight headless shell), which can show notifications.
    { name: "desktop-chrome", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "iphone-14", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    command: "node backend/local/server.js",
    url: "http://127.0.0.1:5199/api/health",
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: "5199",
      HOST: "127.0.0.1",
      ENV_FILE: "tests/e2e/.no-env",
      LOCAL_DATA_DIR: "test-results/e2e-data",
      TEXT_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
      APP_ACCESS_KEY: "",
      TICK_INTERVAL_MS: "0",
      VAPID_PUBLIC_KEY: env.VAPID_PUBLIC_KEY || "",
      VAPID_PRIVATE_KEY: env.VAPID_PRIVATE_KEY || "",
    },
  },
});
