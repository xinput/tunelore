import { tuneloreApi } from "./api";

export type PushSupport = "supported" | "ios-needs-home-screen" | "unsupported";

export function isIos(): boolean {
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS reports a desktop Mac UA but has touch.
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushSupport(): PushSupport {
  if (typeof navigator === "undefined") return "unsupported";
  if (isIos() && !isStandalone()) return "ios-needs-home-screen";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  return "supported";
}

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").catch((error) => {
    console.error("Service worker registration failed", error);
  });
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function keyMatches(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

// Must be called from a click handler (permission prompt needs a user gesture).
export async function enablePush(): Promise<
  "enabled" | "denied" | "dismissed" | "unsupported"
> {
  if (pushSupport() !== "supported") return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") {
    const permission = await Notification.requestPermission();
    if (permission === "default") return "dismissed";
    if (permission !== "granted") return "denied";
  }
  return resubscribe();
}

/**
 * Registers this device's push subscription with the server, without ever
 * asking for permission — so it is safe to call outside a click handler, from
 * the startup check. Creates a subscription when the browser has dropped it or
 * when its key no longer matches the server's.
 *
 * Safe to call when the server already has the subscription:
 * `POST /push/subscribe` upserts on the endpoint. That is the point — the
 * server deletes a subscription when the push service answers 410, while the
 * browser keeps holding a usable one, and nothing else ever notices.
 */
export async function resubscribe(): Promise<"enabled" | "unsupported"> {
  // Guards itself rather than trusting callers: without this, a browser with
  // no service worker gets a TypeError instead of "unsupported".
  if (pushSupport() !== "supported") return "unsupported";
  let registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    try {
      registration = await navigator.serviceWorker.register("/sw.js");
    } catch (error) {
      console.error("Service worker registration failed", error);
      return "unsupported";
    }
  }
  if (!registration.active) await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  const { data } = await tuneloreApi.pushKey();
  const serverKey = urlBase64ToUint8Array(data.publicKey);
  if (subscription && !keyMatches(subscription, serverKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: serverKey,
    });
  }
  await tuneloreApi.subscribe(subscription.toJSON());
  return "enabled";
}

export async function disablePush(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await tuneloreApi.unsubscribe(endpoint);
}

export async function currentPushState(): Promise<"on" | "off"> {
  if (pushSupport() !== "supported") return "off";
  if (Notification.permission !== "granted") return "off";
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? "on" : "off";
}
