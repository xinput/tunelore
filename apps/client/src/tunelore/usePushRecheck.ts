import { useEffect, useState } from "react";

import { tuneloreApi } from "./api";
import { getDeviceId } from "./device";
import { enablePush, pushSupport, resubscribe } from "./push";
import { nextPushAction } from "./pushRecheck";

/**
 * Once per page load, not once per mount: Layout re-renders on every route
 * change, and the check must not run again on each of them.
 */
let ran = false;

/** Lets the tests start from a clean slate. */
export function resetPushRecheck(): void {
  ran = false;
}

/** Records this device's intent, so later startup checks honour it. */
async function record(decision: "enabled" | "declined"): Promise<void> {
  const deviceId = getDeviceId();
  if (deviceId === null) return;
  await tuneloreApi.setPushPrompt(deviceId, decision);
}

/**
 * Checks whether this device's push notifications still work, and either
 * repairs them silently or calls `onPrompt` to offer the banner.
 *
 * Support is checked before anything else, as spec 9.1 orders it: where push
 * is unsupported there is no `Notification` to read a permission from, and
 * asking the server first would spend a request and log an error on every
 * single load for those users.
 *
 * Anything that throws is logged and ends the check. Push being off is not a
 * reason to break the page.
 */
export async function runPushRecheck(onPrompt: () => void): Promise<void> {
  if (ran) return;
  ran = true;
  if (pushSupport() !== "supported") return;
  const deviceId = getDeviceId();
  // No device id means no storage, so there is no decision to read or record.
  // Leave push alone rather than ask on every load.
  if (deviceId === null) return;
  try {
    const { data } = await tuneloreApi.pushPrompt(deviceId);
    const action = nextPushAction({
      enabled: true,
      support: pushSupport(),
      permission: Notification.permission,
      decision: data.decision,
    });
    if (action === "repair") await resubscribe();
    if (action === "prompt") onPrompt();
  } catch (error) {
    console.error("Push re-check failed", error);
  }
}

/** The banner's "Turn on". Must be called from a click: see `enablePush`. */
export async function turnOnPush(): Promise<void> {
  try {
    const result = await enablePush();
    // "dismissed" means the browser's own prompt was closed without an answer.
    // That is not a decision, so nothing is recorded and the banner comes back
    // on the next load.
    if (result === "enabled") await record("enabled");
    if (result === "denied") await record("declined");
  } catch (error) {
    console.error("Could not turn push notifications on", error);
  }
}

/** The banner's "Not now". */
export async function declinePush(): Promise<void> {
  try {
    await record("declined");
  } catch (error) {
    console.error("Could not record the push decision", error);
  }
}

export interface PushRecheck {
  showBanner: boolean;
  turnOn: () => Promise<void>;
  notNow: () => Promise<void>;
}

/**
 * Runs the startup check once per page load and exposes the banner's state.
 *
 * `enabled` is false for guests and public-token sessions, which have no
 * account to register a device against.
 */
export function usePushRecheck(enabled: boolean): PushRecheck {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    void runPushRecheck(() => setShowBanner(true));
  }, [enabled]);

  return {
    showBanner,
    turnOn: async () => {
      setShowBanner(false);
      await turnOnPush();
    },
    notNow: async () => {
      setShowBanner(false);
      await declinePush();
    },
  };
}
