import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { SettingsModel } from "../../src/tunelore/models";
import {
  getSettings,
  setBaseline,
  setEventsSyncedAt,
  settingsPatchSchema,
  updateSettings,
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
