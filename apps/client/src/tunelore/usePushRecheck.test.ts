// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { tuneloreApi } from "./api";
import { getDeviceId } from "./device";
import { enablePush, pushSupport, resubscribe } from "./push";
import {
  declinePush,
  resetPushRecheck,
  runPushRecheck,
  turnOnPush,
} from "./usePushRecheck";

vi.mock("./api", () => ({
  tuneloreApi: {
    pushPrompt: vi.fn(async () => ({ data: { decision: null } })),
    setPushPrompt: vi.fn(async () => ({ data: undefined })),
  },
}));
vi.mock("./device", () => ({ getDeviceId: vi.fn(() => "dev1") }));
vi.mock("./push", () => ({
  pushSupport: vi.fn(() => "supported"),
  resubscribe: vi.fn(async () => "enabled"),
  enablePush: vi.fn(async () => "enabled"),
}));

beforeEach(() => {
  vi.clearAllMocks();
  resetPushRecheck();
  vi.stubGlobal("Notification", { permission: "granted" });
});

describe("runPushRecheck", () => {
  // Review Focus 1, second half: no storage means no decision to read, so the
  // check does nothing rather than asking on every load.
  it("makes no requests when there is no device id", async () => {
    vi.mocked(getDeviceId).mockReturnValueOnce(null);
    const onPrompt = vi.fn();

    await runPushRecheck(onPrompt);

    expect(tuneloreApi.pushPrompt).not.toHaveBeenCalled();
    expect(resubscribe).not.toHaveBeenCalled();
    expect(onPrompt).not.toHaveBeenCalled();
  });

  // Spec 9.1 checks support first. On iOS Safari outside the Home Screen,
  // `Notification` does not exist, so reading its permission throws; asking
  // the server first would waste a request and log an error on every load.
  it("makes no requests when push is unsupported, without reading Notification", async () => {
    vi.mocked(pushSupport).mockReturnValueOnce("ios-needs-home-screen");
    vi.stubGlobal("Notification", undefined);
    const onPrompt = vi.fn();

    await runPushRecheck(onPrompt);

    expect(tuneloreApi.pushPrompt).not.toHaveBeenCalled();
    expect(onPrompt).not.toHaveBeenCalled();
  });

  it("repairs silently when permission is still granted", async () => {
    const onPrompt = vi.fn();

    await runPushRecheck(onPrompt);

    expect(resubscribe).toHaveBeenCalledOnce();
    expect(onPrompt).not.toHaveBeenCalled();
    expect(tuneloreApi.setPushPrompt).not.toHaveBeenCalled();
  });

  it("asks when permission was reset", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    const onPrompt = vi.fn();

    await runPushRecheck(onPrompt);

    expect(onPrompt).toHaveBeenCalledOnce();
    expect(resubscribe).not.toHaveBeenCalled();
  });

  it("leaves a declined device alone", async () => {
    vi.mocked(tuneloreApi.pushPrompt).mockResolvedValueOnce({
      data: { decision: "declined" },
    });
    const onPrompt = vi.fn();

    await runPushRecheck(onPrompt);

    expect(resubscribe).not.toHaveBeenCalled();
    expect(onPrompt).not.toHaveBeenCalled();
  });

  it("swallows a failing request", async () => {
    vi.mocked(tuneloreApi.pushPrompt).mockRejectedValueOnce(
      new Error("offline"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(runPushRecheck(vi.fn())).resolves.toBeUndefined();
  });

  it("runs only once per page load", async () => {
    await runPushRecheck(vi.fn());
    await runPushRecheck(vi.fn());

    expect(tuneloreApi.pushPrompt).toHaveBeenCalledOnce();
  });
});

// Spec section 6's intent table, for the banner's two buttons.
describe("turnOnPush", () => {
  it("records enabled when the browser grants permission", async () => {
    await turnOnPush();
    expect(tuneloreApi.setPushPrompt).toHaveBeenCalledWith("dev1", "enabled");
  });

  it("records declined when the browser denies permission", async () => {
    vi.mocked(enablePush).mockResolvedValueOnce("denied");
    await turnOnPush();
    expect(tuneloreApi.setPushPrompt).toHaveBeenCalledWith("dev1", "declined");
  });

  // Closing the browser's own prompt is not an answer, so the banner comes
  // back next load rather than opting the user out.
  it("records nothing when the browser prompt is dismissed", async () => {
    vi.mocked(enablePush).mockResolvedValueOnce("dismissed");
    await turnOnPush();
    expect(tuneloreApi.setPushPrompt).not.toHaveBeenCalled();
  });
});

describe("declinePush", () => {
  it("records declined", async () => {
    await declinePush();
    expect(tuneloreApi.setPushPrompt).toHaveBeenCalledWith("dev1", "declined");
  });
});
