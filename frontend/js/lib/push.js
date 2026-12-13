// Web Push setup. Permission is only requested after the user taps a button
// (iOS requires a user gesture, and the app must be added to the Home Screen).
import { api } from "./api.js";
import { isIOS, isStandalone } from "./ui.js";

export function pushSupport() {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (supported) return { supported: true, permission: Notification.permission };
  if (isIOS() && !isStandalone()) {
    return {
      supported: false,
      reason: "On iPhone, notifications work once the app is on your Home Screen: tap Share → Add to Home Screen, then open it from there (iOS 16.4 or later).",
    };
  }
  return { supported: false, reason: "This browser doesn't support web notifications." };
}

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function currentSubscription() {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager?.getSubscription() ?? null;
}

// Ask for permission (only from a button tap) and register this device.
// `silent` re-registers without asking, when permission was already given.
export async function enablePush({ silent = false } = {}) {
  const support = pushSupport();
  if (!support.supported) throw new Error(support.reason);
  const permission = silent ? Notification.permission : await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Notifications are blocked. Turn them on in iPhone Settings → Notifications → My Flower World."
        : "Notification permission was not granted.",
    );
  }
  const { publicKey } = await api("/push/public-key");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  }
  await api("/push/subscribe", { method: "POST", body: { subscription: sub.toJSON(), device: navigator.userAgent.slice(0, 120) } });
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
