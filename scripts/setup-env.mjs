// Creates .env from .env.example with freshly generated VAPID keys and an app
// access key. Never overwrites an existing .env. Keys stay on this computer.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { generateVapidKeys } from "./lib/vapid.mjs";

const target = new URL("../.env", import.meta.url);
if (existsSync(target)) {
  console.log(".env already exists — leaving it unchanged.");
  process.exit(0);
}

const { publicKey: vapidPublic, privateKey: vapidPrivate } = generateVapidKeys();

let env = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
env = env
  .replace(/^VAPID_PUBLIC_KEY=.*$/m, `VAPID_PUBLIC_KEY=${vapidPublic}`)
  .replace(/^VAPID_PRIVATE_KEY=.*$/m, `VAPID_PRIVATE_KEY=${vapidPrivate}`)
  .replace(/^APP_ACCESS_KEY=.*$/m, `APP_ACCESS_KEY=${randomBytes(24).toString("base64url")}`);
writeFileSync(target, env, { mode: 0o600 });
console.log("Created .env with new VAPID keys and an app access key.");
console.log("Open .env to add AI API keys when you're ready (TEXT_PROVIDER / IMAGE_PROVIDER).");
