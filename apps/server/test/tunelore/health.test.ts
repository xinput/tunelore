import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { Lock } from "../../src/tools/lock";
import { logger } from "../../src/tools/logger";
import {
  JOB_ALERT_AFTER,
  PAUSED,
  USER_ALERT_AFTER,
  recordHealth,
} from "../../src/tunelore/health";
import { HealthModel, PendingPlayModel } from "../../src/tunelore/models";
import { withLock } from "../../src/tunelore/scheduler";
import { authCookie, makeUser, useMemoryMongo } from "./helpers";

useMemoryMongo();

const job = (alert = vi.fn()) => ({
  kind: "job" as const,
  label: "Job",
  alert,
});

describe("recordHealth", () => {
  it("records successes and failures", async () => {
    const now = new Date("2026-11-06T06:00:00Z");
    await recordHealth("job:x", undefined, { ...job(), now });
    await recordHealth("job:x", new Error("boom"), { ...job(), now });
    const e = await HealthModel.findOne({ key: "job:x" }).lean();
    expect(e).toMatchObject({
      kind: "job",
      label: "Job",
      lastSuccessAt: now,
      lastError: "boom",
      failuresInARow: 1,
      alerted: false,
    });
  });

  it("alerts once when a job's streak reaches the threshold", async () => {
    const alert = vi.fn();
    for (let i = 0; i < JOB_ALERT_AFTER + 2; i += 1) {
      await recordHealth("job:y", new Error(`e${i}`), job(alert));
    }
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]![0].title).toBe("Tunelore: Job is failing");
  });

  it("sends a recovery note after an alert, not after a short streak", async () => {
    const alert = vi.fn();
    await recordHealth("job:z", new Error("e"), job(alert));
    await recordHealth("job:z", undefined, job(alert));
    expect(alert).not.toHaveBeenCalled();
    for (let i = 0; i < JOB_ALERT_AFTER; i += 1) {
      await recordHealth("job:z", new Error("e"), job(alert));
    }
    await recordHealth("job:z", undefined, job(alert));
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[1]![0].title).toBe("Tunelore: Job works again");
    expect(
      (await HealthModel.findOne({ key: "job:z" }).lean())?.failuresInARow,
    ).toBe(0);
  });

  it("uses the user threshold for user entries", async () => {
    const alert = vi.fn();
    const opts = { kind: "user" as const, label: "alice", alert };
    for (let i = 0; i < USER_ALERT_AFTER - 1; i += 1) {
      await recordHealth("poll:a", new Error("invalid_client"), opts);
    }
    expect(alert).not.toHaveBeenCalled();
    await recordHealth("poll:a", new Error("invalid_client"), opts);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("never throws, even when the alert fails", async () => {
    vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const alert = vi.fn().mockRejectedValue(new Error("ntfy down"));
    for (let i = 0; i < JOB_ALERT_AFTER; i += 1) {
      await expect(
        recordHealth("job:w", new Error("e"), job(alert)),
      ).resolves.toBeUndefined();
    }
  });
});

describe("paused runs", () => {
  it("are neither a failure nor a success", async () => {
    const alert = vi.fn();
    const now = new Date("2026-11-06T10:00:00Z");
    await recordHealth("job:p", undefined, { ...job(alert), now });
    await recordHealth("job:p", new Error("e"), job(alert));
    await recordHealth("job:p", PAUSED, job(alert));
    await recordHealth("job:p", PAUSED, job(alert));
    const e = await HealthModel.findOne({ key: "job:p" }).lean();
    expect(e).toMatchObject({ failuresInARow: 1, lastSuccessAt: now });
    expect(e?.lastPausedAt).toBeInstanceOf(Date);
    expect(alert).not.toHaveBeenCalled();
  });
});

describe("withLock health", () => {
  it("records each run of a job", async () => {
    vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue(undefined);
    const run = withLock(new Lock("h"), fn, { key: "t", label: "Test job" });
    await run();
    expect(await HealthModel.findOne({ key: "job:t" }).lean()).toMatchObject({
      label: "Test job",
      failuresInARow: 1,
      lastError: "down",
    });
    await run();
    expect(
      (await HealthModel.findOne({ key: "job:t" }).lean())?.failuresInARow,
    ).toBe(0);
  });
});

describe("GET /tunelore/admin/health", () => {
  it("is for admins only", async () => {
    const user = await makeUser();
    await request(app)
      .get("/tunelore/admin/health")
      .set("Cookie", await authCookie(user._id.toString()))
      .expect((r) => expect([401, 403]).toContain(r.status));
  });

  it("returns Spotify usage, jobs and users", async () => {
    const admin = await makeUser({ admin: true });
    await recordHealth("job:releases", undefined, job());
    await recordHealth("poll:u1", new Error("invalid_client"), {
      kind: "user",
      label: "bob",
      alert: vi.fn(),
    });
    const res = await request(app)
      .get("/tunelore/admin/health")
      .set("Cookie", await authCookie(admin._id.toString()))
      .expect(200);
    expect(res.body.spotify).toMatchObject({
      blockedUntil: null,
      sentLastHour: expect.any(Number),
      sentLastDay: expect.any(Number),
      bySource: expect.any(Array),
      topPaths: expect.any(Array),
    });
    expect(res.body.import).toMatchObject({
      waitingPlays: 0,
      waitingTracks: 0,
      perDay: expect.any(Number),
      perHour: expect.any(Number),
      etaMs: null,
    });
    expect(res.body.jobs.map((j: { key: string }) => j.key)).toEqual([
      "job:releases",
    ]);
    expect(res.body.users[0]).toMatchObject({
      label: "bob",
      failuresInARow: 1,
      lastError: "invalid_client",
    });
  });

  it("still loads when the import status fails", async () => {
    const admin = await makeUser({ admin: true });
    await recordHealth("job:releases", undefined, job());
    const spy = vi
      .spyOn(PendingPlayModel, "countDocuments")
      .mockRejectedValue(new Error("timeout"));
    try {
      const res = await request(app)
        .get("/tunelore/admin/health")
        .set("Cookie", await authCookie(admin._id.toString()))
        .expect(200);
      expect(res.body.import).toBeNull();
      expect(res.body.jobs.map((j: { key: string }) => j.key)).toEqual([
        "job:releases",
      ]);
    } finally {
      spy.mockRestore();
    }
  });
});
