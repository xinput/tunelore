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

export interface PushRecheck {
  showBanner: boolean;
  turnOn: () => Promise<void>;
  notNow: () => Promise<void>;
}

/**
 * Checks on startup whether this device's push notifications still work.
 *
 * Repairs them silently when the browser still has permission, and asks only
 * when permission was reset — which is also the only case where asking can
 * achieve anything, since the prompt needs a user gesture.
 *
 * `enabled` is false for guests and public-token sessions, which have no
 * account to register a device against.
 *
 * Every step is best effort: anything that throws is logged and ends the
 * check. Push notifications being off is not a reason to break the page.
 */
export function usePushRecheck(enabled: boolean): PushRecheck {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    if (!enabled || ran) return;
    ran = true;
    const deviceId = getDeviceId();
    // No device id means no storage, so there is no decision to read or
    // record. Leave push alone rather than ask on every single load.
    if (deviceId === null) return;
    void (async () => {
      try {
        const { data } = await tuneloreApi.pushPrompt(deviceId);
        const action = nextPushAction({
          enabled,
          support: pushSupport(),
          permission: Notification.permission,
          decision: data.decision,
        });
        if (action === "repair") await resubscribe();
        if (action === "prompt") setShowBanner(true);
      } catch (error) {
        console.error("Push re-check failed", error);
      }
    })();
  }, [enabled]);

  const record = async (decision: "enabled" | "declined") => {
    const deviceId = getDeviceId();
    if (deviceId === null) return;
    await tuneloreApi.setPushPrompt(deviceId, decision);
  };

  const turnOn = async () => {
    setShowBanner(false);
    try {
      const result = await enablePush();
      // "dismissed" means the browser's own prompt was closed without an
      // answer. That is not a decision, so nothing is recorded and the banner
      // comes back on the next load.
      if (result === "enabled") await record("enabled");
      if (result === "denied") await record("declined");
    } catch (error) {
      console.error("Could not turn push notifications on", error);
    }
  };

  const notNow = async () => {
    setShowBanner(false);
    try {
      await record("declined");
    } catch (error) {
      console.error("Could not record the push decision", error);
    }
  };

  return { showBanner, turnOn, notNow };
}
