import { describe, expect, it } from "vitest";

import type { PushSupport } from "./push";
import { nextPushAction, type PushDecision } from "./pushRecheck";

const base = {
  enabled: true,
  support: "supported" as PushSupport,
  permission: "granted" as NotificationPermission,
  decision: null as PushDecision,
};

describe("nextPushAction", () => {
  it("repairs a granted device with no recorded decision", () => {
    expect(nextPushAction(base)).toBe("repair");
  });

  it("repairs a granted device that previously enabled push", () => {
    expect(nextPushAction({ ...base, decision: "enabled" })).toBe("repair");
  });

  // Review Focus 2: the opt-out must never be undone.
  it.each(["granted", "default", "denied"] as NotificationPermission[])(
    "does nothing for a declined device with permission %s",
    (permission) => {
      expect(
        nextPushAction({ ...base, permission, decision: "declined" }),
      ).toBe("nothing");
    },
  );

  it("prompts when permission was reset and nothing was declined", () => {
    expect(nextPushAction({ ...base, permission: "default" })).toBe("prompt");
  });

  it("does nothing when the browser has denied permission", () => {
    expect(nextPushAction({ ...base, permission: "denied" })).toBe("nothing");
  });

  it.each(["ios-needs-home-screen", "unsupported"] as PushSupport[])(
    "does nothing when support is %s",
    (support) => {
      expect(nextPushAction({ ...base, support })).toBe("nothing");
    },
  );

  // Review Focus 3: guests and shared-link viewers.
  it("does nothing when not enabled for this session", () => {
    expect(nextPushAction({ ...base, enabled: false })).toBe("nothing");
  });
});
