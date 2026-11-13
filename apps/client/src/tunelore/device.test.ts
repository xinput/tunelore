// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getDeviceId } from "./device";

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("getDeviceId", () => {
  it("mints an id once and reuses it", () => {
    const first = getDeviceId();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(getDeviceId()).toBe(first);
    expect(localStorage.getItem("tunelore.deviceId")).toBe(first);
  });

  it("reuses an id already in storage", () => {
    localStorage.setItem("tunelore.deviceId", "existing");
    expect(getDeviceId()).toBe("existing");
  });

  // Review Focus 1: private window, blocked site data.
  // happy-dom's localStorage is not backed by Storage.prototype methods, so a
  // spy on the prototype never fires. Stub the global itself.
  it("returns null when localStorage cannot be read", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {},
    });
    expect(getDeviceId()).toBeNull();
  });

  it("returns null when storage cannot be written", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(getDeviceId()).toBeNull();
  });
});
