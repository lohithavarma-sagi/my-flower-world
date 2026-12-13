// Client-side settings cache. The server is the source of truth (the scheduler
// reads it); a local copy keeps the app usable offline.
import { api } from "./api.js";
import { load, save } from "./storage.js";

let cached = load("settings", null);

export function cachedSettings() {
  return cached;
}

export async function fetchSettings() {
  const { settings } = await api("/settings");
  cached = settings;
  save("settings", settings);
  return settings;
}

export async function getSettings() {
  if (cached) {
    fetchSettings().catch(() => {}); // refresh in the background
    return cached;
  }
  return fetchSettings();
}

export async function updateSettings(patch) {
  const { settings } = await api("/settings", { method: "PUT", body: patch });
  cached = settings;
  save("settings", settings);
  return settings;
}
