import { Types } from "mongoose";
import cron from "node-cron";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Lock } from "../../src/tools/lock";
import { logger } from "../../src/tools/logger";
import { runEventSync } from "../../src/tunelore/events/sync";
import { restoreSpotifyBlock } from "../../src/tunelore/health";
import { getGlobal, tuneloreModels } from "../../src/tunelore/models";
import { initVapid } from "../../src/tunelore/notifications";
import { runReleaseSync } from "../../src/tunelore/releases";
import {
  isSyncRunning,
  isWeeklyBuildRunning,
  startTunelore,
  triggerSync,
  triggerWeeklyBuild,
  withLock,
} from "../../src/tunelore/scheduler";
import { fillMissingSettings } from "../../src/tunelore/settings";
import { runWeeklyBuild } from "../../src/tunelore/weekly/run";
import { ensureWrappedIndexes } from "../../src/tunelore/wrapped/indexes";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
// Health tracking writes to Mongo, which these tests do not start.
vi.mock("../../src/tunelore/health", () => ({
  PAUSED: Symbol("paused"),
  SPOTIFY_JOBS: new Set(["releases", "weekly", "pending-plays"]),
  recordHealth: vi.fn(),
  restoreSpotifyBlock: vi.fn(async () => {}),
}));
vi.mock("../../src/tunelore/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/tunelore/settings")>()),
  fillMissingSettings: vi.fn(async () => 0),
}));
vi.mock("node-cron", () => ({
  default: { schedule: vi.fn(), validate: vi.fn() },
}));
vi.mock("../../src/tunelore/models", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/tunelore/models")>()),
  getGlobal: vi.fn(),
}));
vi.mock("../../src/tunelore/notifications", () => ({
  initVapid: vi.fn().mockResolvedValue("key"),
}));
vi.mock("../../src/tunelore/releases", () => ({
  runReleaseSync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/tunelore/weekly/run", () => ({
  runWeeklyBuild: vi.fn().mockResolvedValue(undefined),
  defaultWeeklyDeps: vi.fn(() => ({ syncReleases: vi.fn() })),
}));
vi.mock("../../src/tunelore/concerts/setlists", async (importOriginal) => ({
  ...(await importOriginal()),
  dedupeStoredLineups: vi.fn(async () => 0),
}));
vi.mock("../../src/tunelore/concerts/store", async (importOriginal) => ({
  ...(await importOriginal()),
  deleteDroppedEntries: vi.fn(async () => 0),
}));
vi.mock("../../src/tunelore/playedTime", () => ({
  backfillPlayedMs: vi.fn().mockResolvedValue(0),
}));
vi.mock("../../src/tunelore/pendingPlays", async (importOriginal) => ({
  ...(await importOriginal()),
  restoreImportRequests: vi.fn(async () => {}),
}));
vi.mock("../../src/tunelore/avatars", () => ({
  backfillAvatars: vi.fn(async () => {}),
}));
vi.mock("../../src/tunelore/wrapped/indexes", () => ({
  ensureWrappedIndexes: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/tunelore/events/sync", () => ({
  runEventSync: vi.fn().mockResolvedValue(undefined),
  syncUserEvents: vi.fn().mockResolvedValue(undefined),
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

  it("does not stay marked running when taking the lock fails", async () => {
    const lock = {
      lock: vi
        .fn()
        .mockRejectedValueOnce(new Error("lock"))
        .mockResolvedValue(undefined),
      unlock: vi.fn(),
    } as unknown as Lock;
    const job = vi.fn().mockResolvedValue(undefined);
    const run = withLock(lock, job);
    await expect(run()).resolves.toBeUndefined();
    expect(lock.unlock).not.toHaveBeenCalled();
    await run();
    expect(job).toHaveBeenCalledTimes(1);
    expect(lock.unlock).toHaveBeenCalledTimes(1);
  });
});

describe("triggerSync", () => {
  beforeEach(() => {
    vi.mocked(runReleaseSync).mockClear();
    vi.mocked(runEventSync).mockClear();
  });

  it("runs the release sync, then the event sync", async () => {
    const order: string[] = [];
    vi.mocked(runReleaseSync).mockImplementationOnce(async () => {
      order.push("release");
    });
    vi.mocked(runEventSync).mockImplementationOnce(async () => {
      order.push("event");
    });
    await triggerSync();
    expect(order).toEqual(["release", "event"]);
  });

  it("with a user id, forces that user's event sync instead of the due check", async () => {
    const { syncUserEvents } = await import("../../src/tunelore/events/sync");
    const id = new Types.ObjectId();
    await triggerSync(id);
    expect(runReleaseSync).toHaveBeenCalledTimes(1);
    expect(syncUserEvents).toHaveBeenCalledWith(id);
    expect(runEventSync).not.toHaveBeenCalled();
  });

  it("skips a sync that is already running", async () => {
    let release!: () => void;
    vi.mocked(runReleaseSync).mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    const first = triggerSync();
    await vi.waitFor(() => expect(runReleaseSync).toHaveBeenCalledTimes(1));
    await triggerSync();
    expect(runReleaseSync).toHaveBeenCalledTimes(1);
    release();
    await first;
  });

  it("skips a repeated Sync now for the same user instead of queueing it", async () => {
    let release!: () => void;
    vi.mocked(runReleaseSync).mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    const id = new Types.ObjectId();
    const first = triggerSync(id);
    await vi.waitFor(() => expect(runReleaseSync).toHaveBeenCalledTimes(1));
    expect(isSyncRunning(new Types.ObjectId(id.toString()))).toBe(true);
    await triggerSync(id);
    await triggerSync(new Types.ObjectId(id.toString()));
    release();
    await first;
    expect(runReleaseSync).toHaveBeenCalledTimes(1);
    expect(isSyncRunning(id)).toBe(false);

    // Once it finished, the user can sync again.
    await triggerSync(id);
    expect(runReleaseSync).toHaveBeenCalledTimes(2);
  });
});

describe("startTunelore", () => {
  beforeEach(() => {
    vi.mocked(cron.schedule).mockClear();
    vi.mocked(cron.validate).mockReset();
    vi.mocked(initVapid).mockClear();
    vi.mocked(logger.error).mockClear();
    vi.mocked(runReleaseSync).mockClear();
    vi.mocked(runEventSync).mockClear();
    vi.mocked(getGlobal).mockResolvedValue({
      releasesCheckedAt: new Date("2026-09-30T08:00:00Z"),
    } as never);
    delete process.env.RELEASE_CRON;
  });

  const stubIndexes = () =>
    tuneloreModels.forEach((m) =>
      vi.spyOn(m, "syncIndexes").mockResolvedValue([] as never),
    );

  it("syncs indexes, inits VAPID, then schedules both jobs", async () => {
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
    expect(ensureWrappedIndexes).toHaveBeenCalledTimes(1);
    expect(order.at(-1)).toBe("vapid");
    expect(order.filter((o) => o === "index")).toHaveLength(
      tuneloreModels.length,
    );
    const calls = vi.mocked(cron.schedule).mock.calls;
    expect(calls.map((c) => c[0])).toEqual([
      "0 * * * *",
      "30 * * * *",
      "15 * * * *",
      "0 4 * * *",
      "30 4 * * *",
      "45 4 * * *",
      "*/10 * * * *",
    ]);

    await (calls[0]![1] as () => Promise<void>)();
    await (calls[1]![1] as () => Promise<void>)();
    await (calls[2]![1] as () => Promise<void>)();
    expect(runReleaseSync).toHaveBeenCalledWith({}, { onlyDue: true });
    expect(runEventSync).toHaveBeenCalledWith();
    expect(runWeeklyBuild).toHaveBeenCalledWith(expect.anything(), {
      onlyDue: true,
    });
  });

  it("warns that RELEASE_CRON is no longer used", async () => {
    process.env.RELEASE_CRON = "0 8 * * *";
    stubIndexes();
    await startTunelore();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("RELEASE_CRON is no longer used"),
    );
  });

  it("runs an initial sync when releases were never checked", async () => {
    vi.mocked(cron.validate).mockReturnValue(true);
    stubIndexes();
    vi.mocked(getGlobal).mockResolvedValue({
      releasesCheckedAt: null,
    } as never);
    await startTunelore();
    await vi.waitFor(() => expect(runEventSync).toHaveBeenCalledTimes(1));
    expect(runReleaseSync).toHaveBeenCalledTimes(1);
  });

  it("does not run an initial sync after a previous release check", async () => {
    vi.mocked(cron.validate).mockReturnValue(true);
    stubIndexes();
    await startTunelore();
    await new Promise((r) => setTimeout(r, 10));
    expect(runReleaseSync).not.toHaveBeenCalled();
    expect(runEventSync).not.toHaveBeenCalled();
  });

  it("still schedules both jobs when init fails", async () => {
    vi.mocked(cron.validate).mockReturnValue(true);
    tuneloreModels.forEach((m) =>
      vi.spyOn(m, "syncIndexes").mockRejectedValue(new Error("db down")),
    );
    await expect(startTunelore()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      "Tunelore: index sync failed",
      expect.any(Error),
    );
    expect(vi.mocked(cron.schedule).mock.calls).toHaveLength(7);
  });

  it("restores the Spotify block even when a later init step fails", async () => {
    stubIndexes();
    vi.mocked(restoreSpotifyBlock).mockClear();
    vi.mocked(fillMissingSettings).mockRejectedValueOnce(new Error("db down"));
    await startTunelore();
    expect(restoreSpotifyBlock).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      "Tunelore: init failed",
      expect.any(Error),
    );
    expect(vi.mocked(cron.schedule).mock.calls).toHaveLength(7);
  });
});

describe("triggerWeeklyBuild", () => {
  beforeEach(() => {
    vi.mocked(runWeeklyBuild).mockReset();
  });

  it("builds the given user regardless of the schedule", async () => {
    vi.mocked(runWeeklyBuild).mockResolvedValue(undefined);
    const id = new Types.ObjectId();
    await triggerWeeklyBuild(id);
    expect(runWeeklyBuild).toHaveBeenCalledWith(expect.anything(), {
      userIds: [id],
    });
  });

  it("a rebuild during a running weekly build is skipped, not run twice", async () => {
    let finish!: () => void;
    vi.mocked(runWeeklyBuild).mockImplementation(
      () =>
        new Promise<void>((r) => {
          finish = r;
        }),
    );
    const first = triggerWeeklyBuild();
    await new Promise((r) => setTimeout(r, 0));
    expect(isWeeklyBuildRunning()).toBe(true);
    await triggerWeeklyBuild(new Types.ObjectId());
    expect(runWeeklyBuild).toHaveBeenCalledTimes(1);
    finish();
    await first;
    expect(isWeeklyBuildRunning()).toBe(false);
  });
});
