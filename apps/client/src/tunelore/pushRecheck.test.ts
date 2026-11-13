import { beforeEach, describe, expect, it, vi } from "vitest";

import { tuneloreApi } from "./api";
import { getDeviceId } from "./device";
import type { PushSupport } from "./push";
import {
  nextPushAction,
  recordPushDecision,
  type PushDecision,
} from "./pushRecheck";

vi.mock("./api", () => ({
  tuneloreApi: { setPushPrompt: vi.fn(async () => ({ data: undefined })) },
}));
vi.mock("./device", () => ({ getDeviceId: vi.fn(() => "dev1") }));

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

describe("recordPushDecision", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("writes the decision for this device", async () => {
    expect(await recordPushDecision("declined")).toBe("saved");
    expect(tuneloreApi.setPushPrompt).toHaveBeenCalledWith("dev1", "declined");
  });

  // No storage means no id, so there is nothing to key a decision on.
  it("skips when there is no device id", async () => {
    vi.mocked(getDeviceId).mockReturnValueOnce(null);
    expect(await recordPushDecision("enabled")).toBe("skipped");
    expect(tuneloreApi.setPushPrompt).not.toHaveBeenCalled();
  });

  // Push itself has already changed by the time this runs, so a caller must be
  // able to tell "the switch failed" from "only the memory of it failed".
  it("reports a failed write instead of throwing", async () => {
    vi.mocked(tuneloreApi.setPushPrompt).mockRejectedValueOnce(
      new Error("500"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await recordPushDecision("enabled")).toBe("failed");
  });
});
