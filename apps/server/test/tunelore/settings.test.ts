import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { SettingsModel } from "../../src/tunelore/models";
import {
  getSettings,
  isWeeklyDue,
  setBaseline,
  setEventsSyncedAt,
  setWeeklyState,
  settingsPatchSchema,
  updateSettings,
  weeklyCapsError,
  weeklySlotAt,
} from "../../src/tunelore/settings";
import { useMemoryMongo } from "./helpers";

useMemoryMongo();

it("creates defaults on first read", async () => {
  const s = await getSettings(new Types.ObjectId());
  expect(s.scope).toEqual({ playThreshold: 20, windowDays: 180 });
  expect(s.events.intervalHours).toBe(24);
  expect(s.events.radiusKm).toBe(65);
  expect(s.baselineAt).toEqual({ releases: null, events: null });
});

it("partial update keeps other fields", async () => {
  const id = new Types.ObjectId();
  await updateSettings(id, { ntfy: { topic: "abc" } });
  await updateSettings(id, { scope: { windowDays: 30 } });
  const s = await getSettings(id);
  expect(s.ntfy.topic).toBe("abc");
  expect(s.scope).toEqual({ playThreshold: 20, windowDays: 30 });
});

it("null clears ntfy values", async () => {
  const id = new Types.ObjectId();
  await updateSettings(id, { ntfy: { topic: "abc", url: "https://ntfy.sh" } });
  const s = await updateSettings(id, { ntfy: { topic: null } });
  expect(s.ntfy).toEqual({ url: "https://ntfy.sh", topic: null });
});

it("setBaseline and setEventsSyncedAt write server-owned fields", async () => {
  const id = new Types.ObjectId();
  const at = new Date("2026-01-02T03:04:05Z");
  await setBaseline(id, "release", at);
  await setBaseline(id, "event", at);
  await setEventsSyncedAt(id, at);
  const s = await getSettings(id);
  expect(s.baselineAt).toEqual({ releases: at, events: at });
  expect(s.events.lastSyncAt).toEqual(at);
});

it("schema accepts a valid full patch", () => {
  const r = settingsPatchSchema.safeParse({
    ntfy: { url: "https://ntfy.sh", topic: "a_b-1" },
    notify: { releases: false },
    events: { lat: 52.5, lon: 13.4, radiusKm: 100, intervalHours: 168 },
    scope: { playThreshold: 5, windowDays: 90 },
  });
  expect(r.success).toBe(true);
});

it.each([
  [{ events: { intervalHours: 5 } }],
  [{ events: { lat: 91 } }],
  [{ scope: { playThreshold: 0 } }],
  [{ ntfy: { url: "not a url" } }],
  [{ ntfy: { url: "file:///etc/passwd" } }],
  [{ ntfy: { topic: "has space" } }],
  [{ events: { radiusKm: 501 } }],
  [{ events: { lastSyncAt: new Date() } }],
  [{ baselineAt: { releases: null } }],
])("schema rejects %j", (input) => {
  expect(settingsPatchSchema.strict().safeParse(input).success).toBe(false);
  expect(settingsPatchSchema.safeParse(input).success).toBe(false);
});

describe("release interval setting", () => {
  it("defaults to 24 hours, never synced", async () => {
    const s = await getSettings(new Types.ObjectId());
    expect(s.releases).toEqual({ intervalHours: 24, lastSyncAt: null });
  });

  it("fills the release interval for settings saved before it existed", async () => {
    const id = new Types.ObjectId();
    await SettingsModel.collection.insertOne({
      userId: id,
      ntfy: { url: null, topic: null },
      notify: { releases: true, events: true },
      events: {
        lat: null,
        lon: null,
        radiusKm: 65,
        intervalHours: 24,
        fallbackProviders: false,
        lastSyncAt: null,
      },
      scope: { playThreshold: 20, windowDays: 180 },
      baselineAt: { releases: null, events: null },
    });
    expect((await getSettings(id)).releases).toEqual({
      intervalHours: 24,
      lastSyncAt: null,
    });
  });

  it("accepts the same intervals as concerts and rejects others", () => {
    expect(
      settingsPatchSchema.safeParse({ releases: { intervalHours: 6 } }).success,
    ).toBe(true);
    expect(
      settingsPatchSchema.safeParse({ releases: { intervalHours: 5 } }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({ releases: { lastSyncAt: null } }).success,
    ).toBe(false);
  });
});

describe("weekly settings", () => {
  it("defaults to off, Friday 06:00, 50/15/20", async () => {
    const s = await getSettings(new Types.ObjectId());
    expect(s.weekly).toEqual({
      enabled: false,
      total: 50,
      releasesCap: 15,
      topCap: 20,
      day: 5,
      hour: 6,
      playlistId: null,
      lastBuiltAt: null,
      lastAttemptAt: null,
      lastRecommended: [],
      coverVersion: null,
    });
  });

  it("stores lastRecommended as an array", async () => {
    const id = new Types.ObjectId();
    await setWeeklyState(id, {
      lastRecommended: [{ artistId: "x", artistName: "X" }],
    });
    expect((await getSettings(id)).weekly.lastRecommended).toEqual([
      { artistId: "x", artistName: "X" },
    ]);
  });

  it("rejects lastRecommended in a settings patch", () => {
    expect(
      settingsPatchSchema.safeParse({ weekly: { lastRecommended: [] } })
        .success,
    ).toBe(false);
  });

  it("fills weekly defaults for settings saved before it existed", async () => {
    const id = new Types.ObjectId();
    await SettingsModel.collection.insertOne({
      userId: id,
      ntfy: { url: null, topic: null },
      notify: { releases: true, events: true },
      scope: { playThreshold: 20, windowDays: 180 },
      baselineAt: { releases: null, events: null },
    });
    const s = await getSettings(id);
    expect(s.weekly.total).toBe(50);
    expect(s.weekly.enabled).toBe(false);
  });

  it("a weekly patch on legacy settings keeps the other weekly defaults", async () => {
    const id = new Types.ObjectId();
    await SettingsModel.collection.insertOne({
      userId: id,
      ntfy: { url: null, topic: null },
      notify: { releases: true, events: true },
      scope: { playThreshold: 20, windowDays: 180 },
      baselineAt: { releases: null, events: null },
    });
    await updateSettings(id, { weekly: { enabled: true } });
    const { weekly } = await getSettings(id);
    expect(weekly).toEqual({
      enabled: true,
      total: 50,
      releasesCap: 15,
      topCap: 20,
      day: 5,
      hour: 6,
      playlistId: null,
      lastBuiltAt: null,
      lastAttemptAt: null,
      lastRecommended: [],
      coverVersion: null,
    });
    expect(isWeeklyDue(weekly, new Date(2026, 9, 9, 6, 15))).toBe(true);
  });

  it("a releases patch on legacy settings keeps lastSyncAt null", async () => {
    const id = new Types.ObjectId();
    await SettingsModel.collection.insertOne({
      userId: id,
      ntfy: { url: null, topic: null },
      notify: { releases: true, events: true },
      scope: { playThreshold: 20, windowDays: 180 },
      baselineAt: { releases: null, events: null },
    });
    await updateSettings(id, { releases: { intervalHours: 6 } });
    expect((await getSettings(id)).releases).toEqual({
      intervalHours: 6,
      lastSyncAt: null,
    });
  });

  it("partial weekly update keeps the other weekly fields", async () => {
    const id = new Types.ObjectId();
    await updateSettings(id, { weekly: { enabled: true } });
    const s = await getSettings(id);
    expect(s.weekly.enabled).toBe(true);
    expect(s.weekly.total).toBe(50);
  });

  it("setWeeklyState writes the server-owned fields", async () => {
    const id = new Types.ObjectId();
    const at = new Date("2026-10-09T06:15:00Z");
    await setWeeklyState(id, { playlistId: "pl1" });
    await setWeeklyState(id, { lastBuiltAt: at });
    const s = await getSettings(id);
    expect(s.weekly.playlistId).toBe("pl1");
    expect(s.weekly.lastBuiltAt).toEqual(at);
  });

  it("patch schema accepts valid values and rejects invalid ones", () => {
    const ok = (weekly: object) =>
      settingsPatchSchema.safeParse({ weekly }).success;
    expect(
      ok({
        enabled: true,
        total: 20,
        releasesCap: 0,
        topCap: 100,
        day: 0,
        hour: 23,
      }),
    ).toBe(true);
    expect(ok({ playlistId: "x" })).toBe(false);
    expect(ok({ lastBuiltAt: null })).toBe(false);
    expect(ok({ total: 19 })).toBe(false);
    expect(ok({ total: 101 })).toBe(false);
    expect(ok({ total: 50.5 })).toBe(false);
    expect(ok({ releasesCap: -1 })).toBe(false);
    expect(ok({ day: 7 })).toBe(false);
    expect(ok({ hour: 24 })).toBe(false);
  });

  it("weeklyCapsError flags caps above the total", () => {
    expect(weeklyCapsError({ total: 30, releasesCap: 15, topCap: 20 })).toBe(
      "WEEKLY_CAPS_EXCEED_TOTAL",
    );
    expect(
      weeklyCapsError({ total: 35, releasesCap: 15, topCap: 20 }),
    ).toBeNull();
  });
});

describe("isWeeklyDue", () => {
  // 2026-10-09 is a Friday; dates are local time like the scheduler.
  const w = {
    enabled: true,
    day: 5,
    hour: 6,
    lastBuiltAt: null as Date | null,
    lastAttemptAt: null as Date | null,
  };

  it("is due when never built", () => {
    expect(isWeeklyDue(w, new Date(2026, 9, 9, 6, 15))).toBe(true);
  });

  it("is not due when disabled", () => {
    expect(
      isWeeklyDue({ ...w, enabled: false }, new Date(2026, 9, 9, 6, 15)),
    ).toBe(false);
  });

  it("is not due when built after this week's slot", () => {
    expect(
      isWeeklyDue(
        { ...w, lastBuiltAt: new Date(2026, 9, 9, 6, 15) },
        new Date(2026, 9, 9, 7, 15),
      ),
    ).toBe(false);
  });

  it("is due at the slot when built last week", () => {
    expect(
      isWeeklyDue(
        { ...w, lastBuiltAt: new Date(2026, 9, 2, 6, 15) },
        new Date(2026, 9, 9, 6, 15),
      ),
    ).toBe(true);
  });

  it("is not due one hour before the slot", () => {
    expect(
      isWeeklyDue(
        { ...w, lastBuiltAt: new Date(2026, 9, 2, 6, 15) },
        new Date(2026, 9, 9, 5, 15),
      ),
    ).toBe(false);
  });

  it("catches up a missed slot later in the week", () => {
    expect(
      isWeeklyDue(
        { ...w, lastBuiltAt: new Date(2026, 9, 2, 6, 15) },
        new Date(2026, 9, 11, 10, 15),
      ),
    ).toBe(true);
  });

  it("waits 6 hours after a failed attempt before retrying", () => {
    const lastWeek = new Date(2026, 9, 2, 6, 15);
    const failed = {
      ...w,
      lastBuiltAt: lastWeek,
      lastAttemptAt: new Date(2026, 9, 9, 6, 15),
    };
    expect(isWeeklyDue(failed, new Date(2026, 9, 9, 7, 15))).toBe(false);
    expect(isWeeklyDue(failed, new Date(2026, 9, 9, 12, 15))).toBe(true);
  });

  it("ignores an attempt from before this week's slot", () => {
    expect(
      isWeeklyDue(
        {
          ...w,
          lastBuiltAt: new Date(2026, 9, 2, 6, 15),
          lastAttemptAt: new Date(2026, 9, 9, 5, 15),
        },
        new Date(2026, 9, 9, 6, 15),
      ),
    ).toBe(true);
  });

  it("finds the previous Sunday slot", () => {
    expect(weeklySlotAt(0, 23, new Date(2026, 9, 9, 6, 0))).toEqual(
      new Date(2026, 9, 4, 23, 0),
    );
  });

  it("uses today's slot once its hour has started", () => {
    expect(weeklySlotAt(5, 6, new Date(2026, 9, 9, 6, 0))).toEqual(
      new Date(2026, 9, 9, 6, 0),
    );
  });
});
