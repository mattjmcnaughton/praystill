// Web Push in the browser, ported from Koach's push.ts (which ported Aleph's).
// Reminders need a service worker, the browser's permission and a
// subscription the server keeps as a push device. iOS offers them only to a
// Home Screen app, and asks for permission only in response to a tap.
import { useEffect } from "react";
import { apiWrite } from "./api";

/** What Settings shows for reminders on this phone or browser. */
export type PushState = "unsupported" | "needs_home_screen" | "blocked" | "off" | "on";

const DEVICE_KEY = "praystill:push-device";
// iOS can drop a subscription silently, so it is registered again on every
// launch and return to the front, at most this often.
const REFRESH_MS = 10 * 60 * 1000;

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function installState(): "ok" | "needs_home_screen" | "unsupported" {
  // A Safari tab on iPhone has no push at all; the Home Screen app does.
  if (isIos() && !isStandalone()) return "needs_home_screen";
  const supported =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return supported ? "ok" : "unsupported";
}

function permission(): NotificationPermission {
  return "Notification" in window ? Notification.permission : "denied";
}

async function worker(): Promise<ServiceWorkerRegistration> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("service worker unavailable")), 10000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );
}

async function subscription(): Promise<PushSubscription | null> {
  if (installState() !== "ok") return null;
  return (await worker()).pushManager.getSubscription();
}

function sameBytes(a: ArrayBuffer, b: Uint8Array): boolean {
  const left = new Uint8Array(a);
  return left.length === b.length && left.every((byte, i) => byte === b[i]);
}

let lastRefresh = Number.NEGATIVE_INFINITY;
let pending: Promise<void> | null = null;

async function register(key: string): Promise<void> {
  const registration = await worker();
  const want = keyBytes(key);
  let existing = await registration.pushManager.getSubscription();
  // A subscription made under an earlier server key can never be sent to with
  // this one: replace it, and the old endpoint answers 410 and is forgotten.
  const made = existing?.options?.applicationServerKey;
  if (existing && made && !sameBytes(made, want)) {
    await existing.unsubscribe();
    existing = null;
  }
  const sub =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: want,
    }));
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error("the browser gave an incomplete subscription");
  }
  const device = await apiWrite<{ id: number }>("/api/push-devices", {
    method: "POST",
    body: {
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      time_zone: timeZone(),
    },
  });
  try {
    localStorage.setItem(DEVICE_KEY, String(device.id));
  } catch {
    /* Optional: the server owns the device. */
  }
  lastRefresh = Date.now();
}

/** Whether the person turned reminders on in this browser and hasn't stopped them. */
function chosen(): boolean {
  try {
    return localStorage.getItem(DEVICE_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Register again on launch and on return to the front, only where the person
 * turned reminders on: permission outlives "Stop on this phone", so it alone
 * would sign the phone up again.
 */
function refresh(key: string): Promise<void> {
  if (installState() !== "ok" || permission() !== "granted" || !chosen()) {
    return Promise.resolve();
  }
  if (pending) return pending;
  if (Date.now() - lastRefresh < REFRESH_MS) return Promise.resolve();
  pending = register(key).finally(() => {
    pending = null;
  });
  return pending;
}

/**
 * Register the service worker, and this phone's subscription again on every
 * launch and return to the front: iOS can drop one without a word. It also
 * tells the server the phone's time zone, so reminders follow a traveller.
 */
export function usePushLifecycle(key: string | null | undefined): void {
  useEffect(() => {
    if (!key || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* Reminders then read as unavailable; nothing else depends on it. */
    });
    const again = () => {
      if (document.visibilityState === "visible") refresh(key).catch(() => {});
    };
    again();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [key]);
}

/**
 * Ask for permission and subscribe. Call it straight from the tap handler:
 * iOS shows its prompt only in response to one. False when not allowed.
 */
export async function enable(key: string): Promise<boolean> {
  const asked = permission() === "default" ? await Notification.requestPermission() : permission();
  if (asked !== "granted") return false;
  await register(key);
  return true;
}

/** Stop reminders on this phone: unsubscribe and forget the device. */
export async function disable(): Promise<void> {
  let id: string | null = null;
  try {
    id = localStorage.getItem(DEVICE_KEY);
    localStorage.removeItem(DEVICE_KEY);
  } catch {
    /* optional */
  }
  await Promise.allSettled([
    id ? apiWrite(`/api/push-devices/${encodeURIComponent(id)}`, { method: "DELETE" }) : null,
    subscription().then((sub) => sub?.unsubscribe()),
  ]);
  lastRefresh = Number.NEGATIVE_INFINITY;
}

/** What this phone or browser can do about reminders. */
export async function pushState(): Promise<PushState> {
  const install = installState();
  if (install !== "ok") return install;
  if (permission() === "denied") return "blocked";
  if (permission() !== "granted") return "off";
  return (await subscription()) ? "on" : "off";
}
