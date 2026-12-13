import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { generateVapidKeys } from "../../scripts/lib/vapid.mjs";

const require = createRequire(new URL("../../backend/package.json", import.meta.url));
const webpush = require("web-push");

test("generated VAPID keys are accepted by web-push and produce an encrypted request", () => {
  const keys = generateVapidKeys();
  assert.equal(Buffer.from(keys.publicKey, "base64url").length, 65);
  assert.equal(Buffer.from(keys.privateKey, "base64url").length, 32);
  // A browser-like subscription.
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const subscription = {
    endpoint: "https://web.push.apple.com/QExample",
    keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") },
  };
  const details = webpush.generateRequestDetails(subscription, JSON.stringify({ title: "Jai Shree Ram" }), {
    vapidDetails: { subject: "https://github.com/lohithavarmasagi/my-flower-world", publicKey: keys.publicKey, privateKey: keys.privateKey },
    TTL: 3600,
  });
  assert.equal(details.method, "POST");
  assert.match(details.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(details.headers["Content-Encoding"], "aes128gcm");
  assert.ok(details.body.length > 0);
});
