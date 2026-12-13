// Web Push (VAPID). Works with iOS 16.4+ Home Screen web apps, macOS/desktop
// browsers and Android. Expired subscriptions are removed automatically.
import webpush from "web-push";
import { createHash } from "node:crypto";

export const subscriptionSk = (endpoint) =>
  `PUSHSUB#${createHash("sha256").update(endpoint).digest("hex").slice(0, 32)}`;

export function validateSubscription(sub) {
  return (
    sub &&
    typeof sub.endpoint === "string" &&
    /^https:\/\//.test(sub.endpoint) &&
    sub.endpoint.length < 1000 &&
    sub.keys &&
    typeof sub.keys.p256dh === "string" &&
    typeof sub.keys.auth === "string"
  );
}

export function createPush(config, store, { sender } = {}) {
  const enabled = Boolean(config.vapidPublicKey && config.vapidPrivateKey);
  const send =
    sender ||
    ((sub, payload, opts = {}) =>
      webpush.sendNotification(sub, payload, {
        TTL: opts.ttl ?? 60 * 60,
        urgency: opts.urgency || "normal",
        ...(opts.topic ? { topic: opts.topic } : {}),
        vapidDetails: {
          subject: config.vapidSubject,
          publicKey: config.vapidPublicKey,
          privateKey: config.vapidPrivateKey,
        },
      }));

  return {
    enabled: enabled || Boolean(sender),
    publicKey: config.vapidPublicKey,
    // payload: { title, body, url, tag }; options: { ttl, urgency, topic }
    async notifyAll(payload, options = {}) {
      if (!enabled && !sender) return { sent: 0, failed: 0, skipped: "Push is not configured (no VAPID keys)." };
      const subs = await store.query("PUSHSUB#");
      let sent = 0;
      let failed = 0;
      await Promise.all(
        subs.map(async (item) => {
          try {
            await send(item.subscription, JSON.stringify(payload), options);
            sent++;
          } catch (err) {
            failed++;
            if (err.statusCode === 404 || err.statusCode === 410) await store.delete(item.sk);
            else console.error("push failed", err.statusCode, err.body || err.message);
          }
        }),
      );
      return { sent, failed, subscriptions: subs.length };
    },
  };
}
