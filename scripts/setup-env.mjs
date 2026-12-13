// Creates .env from .env.example with freshly generated VAPID keys and an app
// access key. Never overwrites an existing .env. Keys stay on this computer.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes, generateKeyPairSync } from "node:crypto";

const target = new URL("../.env", import.meta.url);
if (existsSync(target)) {
  console.log(".env already exists — leaving it unchanged.");
  process.exit(0);
}

// VAPID keys are a P-256 key pair, base64url encoded (same format web-push uses).
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pubJwk = publicKey.export({ format: "jwk" });
const privJwk = privateKey.export({ format: "jwk" });
const b64u = (b) => Buffer.from(b, "base64url");
const vapidPublic = Buffer.concat([Buffer.from([4]), b64u(pubJwk.x), b64u(pubJwk.y)]).toString("base64url");
const vapidPrivate = privJwk.d;

let env = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
env = env
  .replace(/^VAPID_PUBLIC_KEY=.*$/m, `VAPID_PUBLIC_KEY=${vapidPublic}`)
  .replace(/^VAPID_PRIVATE_KEY=.*$/m, `VAPID_PRIVATE_KEY=${vapidPrivate}`)
  .replace(/^APP_ACCESS_KEY=.*$/m, `APP_ACCESS_KEY=${randomBytes(24).toString("base64url")}`);
writeFileSync(target, env, { mode: 0o600 });
console.log("Created .env with new VAPID keys and an app access key.");
console.log("Open .env to add AI API keys when you're ready (TEXT_PROVIDER / IMAGE_PROVIDER).");
