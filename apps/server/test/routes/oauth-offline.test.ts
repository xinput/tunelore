import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock("../../src/tools/env", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get: (name: string) => env.values[name],
}));

const { offlineDevId } = await import("../../src/routes/oauth");
const { logger } = await import("../../src/tools/logger");

describe("offlineDevId", () => {
  beforeEach(() => {
    env.values = {};
  });

  it("is unset without OFFLINE_DEV_ID", () => {
    expect(offlineDevId()).toBeUndefined();
  });

  it("logs in the offline user in development", () => {
    env.values = { OFFLINE_DEV_ID: "dev", NODE_ENV: "development" };
    expect(offlineDevId()).toBe("dev");
  });

  it("is ignored in production, with one warning", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    env.values = { OFFLINE_DEV_ID: "dev", NODE_ENV: "production" };
    expect(offlineDevId()).toBeUndefined();
    expect(offlineDevId()).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
