import cron from "node-cron";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Lock } from "../../src/tools/lock";
import { runEventSync } from "../../src/tunelore/events/sync";
import { tuneloreModels } from "../../src/tunelore/models";
import { initVapid } from "../../src/tunelore/notifications";
import { runReleaseSync } from "../../src/tunelore/releases";
import { startTunelore, withLock } from "../../src/tunelore/scheduler";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("node-cron", () => ({
  default: { schedule: vi.fn(), validate: vi.fn() },
}));
vi.mock("../../src/tunelore/notifications", () => ({
  initVapid: vi.fn().mockResolvedValue("key"),
}));
vi.mock("../../src/tunelore/releases", () => ({
  runReleaseSync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/tunelore/events/sync", () => ({
  runEventSync: vi.fn().mockResolvedValue(undefined),
}));

describe("withLock", () => {
  it("skips a run while the previous one is still running", async () => {
    let release!: () => void;
    const job = vi.fn(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    const run = withLock(new Lock("t"), job);
    const first = run();
    await run();
    expect(job).toHaveBeenCalledTimes(1);
    release();
    await first;
    const second = run();
    await vi.waitFor(() => expect(job).toHaveBeenCalledTimes(2));
    release();
    await second;
  });

  it("releases after a failing job without rethrowing", async () => {
    const job = vi
      .fn()
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValue(undefined);
    const run = withLock(new Lock("t"), job);
    await expect(run()).resolves.toBeUndefined();
    await run();
    expect(job).toHaveBeenCalledTimes(2);
  });
});

describe("startTunelore", () => {
  beforeEach(() => {
    vi.mocked(cron.schedule).mockClear();
    vi.mocked(cron.validate).mockReset();
    vi.mocked(initVapid).mockClear();
    delete process.env.RELEASE_CRON;
  });

  it("syncs indexes, inits VAPID, then schedules both jobs", async () => {
    vi.mocked(cron.validate).mockReturnValue(true);
    process.env.RELEASE_CRON = "30 6 * * *";
    const order: string[] = [];
    const spies = tuneloreModels.map((m) =>
      vi.spyOn(m, "syncIndexes").mockImplementation((async () => {
        order.push("index");
        return [];
      }) as never),
    );
    vi.mocked(initVapid).mockImplementationOnce(async () => {
      order.push("vapid");
      return "key";
    });
    await startTunelore();
    spies.forEach((s) => expect(s).toHaveBeenCalledTimes(1));
    expect(order.at(-1)).toBe("vapid");
    expect(order.filter((o) => o === "index")).toHaveLength(
      tuneloreModels.length,
    );
    const calls = vi.mocked(cron.schedule).mock.calls;
    expect(calls.map((c) => c[0])).toEqual(["30 6 * * *", "0 * * * *"]);

    await (calls[0]![1] as () => Promise<void>)();
    await (calls[1]![1] as () => Promise<void>)();
    expect(runReleaseSync).toHaveBeenCalledWith();
    expect(runEventSync).toHaveBeenCalledWith();
  });

  it("falls back to the default cron when RELEASE_CRON is invalid", async () => {
    vi.mocked(cron.validate).mockReturnValue(false);
    process.env.RELEASE_CRON = "nonsense";
    tuneloreModels.forEach((m) =>
      vi.spyOn(m, "syncIndexes").mockResolvedValue([] as never),
    );
    await startTunelore();
    expect(vi.mocked(cron.schedule).mock.calls[0]![0]).toBe("0 8 * * *");
  });
});
