import type { PushSupport } from "./push";

/** What this device has recorded; null = it has never answered. */
export type PushDecision = "enabled" | "declined" | null;

/**
 * - `repair`: re-send the subscription, silently. No user interaction.
 * - `prompt`: show the banner. Needs a click, so the permission prompt works.
 * - `nothing`: leave it alone.
 */
export type PushAction = "repair" | "prompt" | "nothing";

/**
 * Decides what the startup check should do, from the three things it can
 * observe plus the recorded decision.
 *
 * `notify.releases` and `notify.events` are deliberately not inputs: they
 * control what gets sent, not whether this device is registered to receive
 * anything, so they must not gate the repair.
 */
export function nextPushAction(input: {
  /** False for guests and public-token sessions. */
  enabled: boolean;
  support: PushSupport;
  permission: NotificationPermission;
  decision: PushDecision;
}): PushAction {
  const { enabled, support, permission, decision } = input;
  if (!enabled) return "nothing";
  if (support !== "supported") return "nothing";
  // Before the permission switch: disablePush() leaves permission at
  // "granted", so a deliberate opt-out is indistinguishable from damage by
  // browser state alone. Only this row tells them apart.
  if (decision === "declined") return "nothing";
  if (permission === "granted") return "repair";
  if (permission === "default") return "prompt";
  return "nothing";
}
