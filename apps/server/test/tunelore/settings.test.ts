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
  fillMissingSettings,
  isSlotDue,
  missingSettingsPaths,
  latestSlot,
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
    expect(s.releases).toEqual({
      intervalHours: 24,
      lastSyncAt: null,
      lastAttemptAt: null,
    });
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
      lastAttemptAt: null,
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
  it("defaults to off, Friday 06:00, 50/20/20", async () => {
    const s = await getSettings(new Types.ObjectId());
    expect(s.weekly).toEqual({
      enabled: false,
      total: 50,
      releasesCap: 20,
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
      releasesCap: 20,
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
      lastAttemptAt: null,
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

  it("counts the day and hour in the user's timezone", () => {
    // Friday 15:00 in Tokyo; the slot is Sunday 23:00 there.
    expect(
      weeklySlotAt(0, 23, new Date("2026-10-09T06:00:00Z"), "Asia/Tokyo"),
    ).toEqual(new Date("2026-10-04T14:00:00Z"));
    // Paris left summer time on Sunday 25 October: 06:00 is UTC+1 again.
    expect(
      weeklySlotAt(0, 6, new Date("2026-10-26T12:00:00Z"), "Europe/Paris"),
    ).toEqual(new Date("2026-10-25T05:00:00Z"));
  });

  it("is due by the user's timezone", () => {
    const weekly = {
      enabled: true,
      day: 5,
      hour: 6,
      lastBuiltAt: new Date("2026-10-02T12:00:00Z"),
      lastAttemptAt: null,
    };
    // 06:15 in New York is 10:15 UTC; 05:15 there is not yet the slot.
    const ny = "America/New_York";
    expect(isWeeklyDue(weekly, new Date("2026-10-09T10:15:00Z"), ny)).toBe(
      true,
    );
    expect(isWeeklyDue(weekly, new Date("2026-10-09T09:15:00Z"), ny)).toBe(
      false,
    );
  });
});

describe("check slots", () => {
  // Local-time dates, so the tests pass in any TZ.
  const at = (day: number, hour: number, min = 0, ms = 0) =>
    new Date(2026, 10, day, hour, min, 0, ms);
  const due = (intervalHours: number, last: Date | null, now: Date) =>
    isSlotDue({ intervalHours, lastSyncAt: last }, now);

  it("counts slots from 06:00 in the user's timezone", () => {
    const ny = "America/New_York";
    // 07:00 in New York (UTC-5): the 12h slot is 06:00 there.
    expect(latestSlot(12, new Date("2026-11-05T12:00:00Z"), ny)).toEqual(
      new Date("2026-11-05T11:00:00Z"),
    );
    // 03:00 there: the slot is 18:00 the day before.
    expect(latestSlot(12, new Date("2026-11-05T08:00:00Z"), ny)).toEqual(
      new Date("2026-11-04T23:00:00Z"),
    );
    // Synced 06:30 New York time; at 17:00 there no new slot has passed.
    const last = new Date("2026-11-05T11:30:00Z");
    const now = new Date("2026-11-05T22:00:00Z");
    expect(isSlotDue({ intervalHours: 12, lastSyncAt: last }, now, ny)).toBe(
      false,
    );
    expect(isSlotDue({ intervalHours: 12, lastSyncAt: last }, now, "UTC")).toBe(
      true,
    );
  });

  it("finds the latest slot from 06:00", () => {
    expect(latestSlot(12, at(5, 17, 59))).toEqual(at(5, 6));
    expect(latestSlot(12, at(5, 18, 30))).toEqual(at(5, 18));
    expect(latestSlot(12, at(5, 3))).toEqual(at(4, 18));
    expect(latestSlot(6, at(5, 1))).toEqual(at(5, 0));
    expect(latestSlot(24, at(5, 5))).toEqual(at(4, 6));
    expect(latestSlot(168, at(5, 7))).toEqual(at(5, 6));
  });

  it("runs 12h checks at 06:00 and 18:00 only", () => {
    const last = at(5, 6, 0, 50);
    expect(due(12, last, at(5, 17))).toBe(false);
    // A later start than the last run still counts: no drift.
    expect(due(12, last, at(5, 18, 0, 10))).toBe(true);
    expect(due(12, at(5, 18, 0, 10), at(5, 19))).toBe(false);
  });

  it("retries every hour after a failed slot", () => {
    expect(due(12, at(5, 6), at(5, 19))).toBe(true);
    expect(due(12, at(5, 6), at(5, 23))).toBe(true);
  });

  it("skips the next slot right after a Sync now", () => {
    expect(due(12, at(5, 17, 30), at(5, 18))).toBe(false);
    expect(due(12, at(5, 17, 30), at(6, 6))).toBe(true);
    expect(due(12, at(5, 14, 23), at(5, 18))).toBe(false);
    expect(due(12, at(5, 11, 0), at(5, 18))).toBe(true);
  });

  it("lands multi-day intervals on 06:00 of the due day", () => {
    expect(due(48, at(2, 6), at(3, 6))).toBe(false);
    expect(due(48, at(2, 6), at(4, 6))).toBe(true);
    expect(due(168, at(2, 6), at(8, 6))).toBe(false);
    expect(due(168, at(2, 6), at(9, 6))).toBe(true);
    expect(due(48, at(2, 14), at(4, 6))).toBe(true);
  });

  it("is due when never synced", () => {
    expect(due(12, null, at(5, 11))).toBe(true);
  });
});

describe("missing settings", () => {
  it("finds missing sections and missing fields inside sections", () => {
    expect(
      missingSettingsPaths(
        { userId: 1, a: { x: 1, y: [2] }, b: { z: null }, c: 3 },
        { a: { x: 9 }, c: 4 },
      ),
    ).toEqual({ "a.y": [2], b: { z: null } });
  });

  it("fills every old document once at startup", async () => {
    const id = new Types.ObjectId();
    await SettingsModel.collection.insertOne({
      userId: id,
      ntfy: { url: "https://ntfy.sh", topic: "t" },
      notify: { releases: false, events: true },
      scope: { playThreshold: 5, windowDays: 30 },
      weekly: { enabled: true },
      baselineAt: { releases: null, events: null },
    });
    expect(await fillMissingSettings()).toBe(1);
    expect(await fillMissingSettings()).toBe(0);
    const raw = await SettingsModel.collection.findOne({ userId: id });
    expect(raw?.events).toMatchObject({ intervalHours: 24, lastSyncAt: null });
    expect(raw?.weekly).toMatchObject({ enabled: true, total: 50, day: 5 });
    expect(raw?.releases).toEqual({
      intervalHours: 24,
      lastSyncAt: null,
      lastAttemptAt: null,
    });
    // Existing values stay.
    expect(raw?.ntfy).toEqual({ url: "https://ntfy.sh", topic: "t" });
    expect(raw?.scope).toEqual({ playThreshold: 5, windowDays: 30 });
  });

  it("an events patch on a document without events keeps the other fields", async () => {
    const id = new Types.ObjectId();
    await SettingsModel.collection.insertOne({
      userId: id,
      ntfy: { url: null, topic: null },
      notify: { releases: true, events: true },
      scope: { playThreshold: 20, windowDays: 180 },
      baselineAt: { releases: null, events: null },
    });
    await updateSettings(id, { events: { radiusKm: 100 } });
    const raw = await SettingsModel.collection.findOne({ userId: id });
    expect(raw?.events).toMatchObject({
      radiusKm: 100,
      intervalHours: 24,
      lastSyncAt: null,
    });
  });
});
