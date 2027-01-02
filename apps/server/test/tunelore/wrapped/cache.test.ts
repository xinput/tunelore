import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { InfosModel } from "../../../src/database/Models";
import type { User } from "../../../src/database/schemas/user";
import {
  ConcertEventModel,
  ConcertModel,
  WrappedCacheModel,
} from "../../../src/tunelore/models";
import { getWrapped } from "../../../src/tunelore/wrapped/cache";
import {
  NoPlaysError,
  WRAPPED_DATA_VERSION,
} from "../../../src/tunelore/wrapped/types";
import { eventDoc } from "../concerts/fixtures";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const NOW = new Date("2026-10-10T12:00:00Z");
const HOUR = 3600_000;

function user(): Promise<User> {
  return makeUser({
    settings: { timezone: "UTC", dateFormat: "default" } as User["settings"],
    firstListenedAt: new Date("2024-01-01T00:00:00Z"),
  });
}

const play = (u: User, iso: string) =>
  playTrack(u._id as Types.ObjectId, "t1", "a1", [new Date(iso)]);

describe("getWrapped", () => {
  it("adds concerts fresh to a cached year and never stores them", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    expect((await getWrapped(u, 2025, NOW)).concerts).toBeNull();
    await ConcertEventModel.create(
      eventDoc("eventim:a", { date: "2025-05-01" }),
    );
    await ConcertModel.create({
      userId: u._id,
      eventKey: "eventim:a",
      status: "completed",
    });
    expect((await getWrapped(u, 2025, NOW)).concerts?.shows).toBe(1);
    const doc = await WrappedCacheModel.findOne({ userId: u._id }).lean();
    expect(doc?.data).not.toHaveProperty("concerts");
  });

  it("recomputes a year after plays were added before it", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    await getWrapped(u, 2025, NOW);
    await play(u, "2024-03-01T10:00:00Z");
    const later = new Date(NOW.getTime() + HOUR);
    await getWrapped(u, 2025, later);
    const doc = await WrappedCacheModel.findOne({ userId: u._id }).lean();
    expect(doc?.computedAt).toEqual(later);
  });

  it("reuses a past year", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    await getWrapped(u, 2025, NOW);
    const first = await WrappedCacheModel.findOne({ userId: u._id }).lean();
    await getWrapped(u, 2025, new Date(NOW.getTime() + 48 * HOUR));
    const second = await WrappedCacheModel.findOne({ userId: u._id }).lean();
    expect(second?.computedAt).toEqual(first?.computedAt);
  });

  it("recomputes a past year after a new play in that year", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    expect((await getWrapped(u, 2025, NOW)).totalPlays).toBe(1);
    await play(u, "2025-04-01T10:00:00Z");
    expect((await getWrapped(u, 2025, NOW)).totalPlays).toBe(2);
  });

  it("recomputes a past year after a timezone change", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    const utc = await getWrapped(u, 2025, NOW);
    u.settings.timezone = "Asia/Tokyo";
    const moved = await getWrapped(u, 2025, NOW);
    expect(moved.start).not.toBe(utc.start);
  });

  it("recomputes after a version bump", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    await WrappedCacheModel.create({
      userId: u._id,
      year: 2025,
      version: WRAPPED_DATA_VERSION - 1,
      playCount: 1,
      data: { totalPlays: 999 },
      computedAt: NOW,
    });
    expect((await getWrapped(u, 2025, NOW)).totalPlays).toBe(1);
  });

  it("an entry with version 3 is rebuilt", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    await WrappedCacheModel.create({
      userId: u._id,
      year: 2025,
      version: 3,
      playCount: 1,
      data: { totalPlays: 999 },
      computedAt: NOW,
    });
    const d = await getWrapped(u, 2025, NOW);
    expect(d.totalPlays).toBe(1);
    expect(d.vibe).toBeNull();
    const doc = await WrappedCacheModel.findOne({ userId: u._id }).lean();
    expect(doc?.version).toBe(4);
  });

  it("reuses the current year under 6 hours and recomputes after", async () => {
    const u = await user();
    await play(u, "2026-03-01T10:00:00Z");
    expect((await getWrapped(u, 2026, NOW)).totalPlays).toBe(1);
    await play(u, "2026-10-10T11:00:00Z");
    expect(
      (await getWrapped(u, 2026, new Date(NOW.getTime() + HOUR))).totalPlays,
    ).toBe(1);
    expect(
      (await getWrapped(u, 2026, new Date(NOW.getTime() + 7 * HOUR)))
        .totalPlays,
    ).toBe(2);
  });

  it("relabels a year that ended after it was cached", async () => {
    const u = await user();
    await play(u, "2025-03-01T10:00:00Z");
    const before = await getWrapped(u, 2025, new Date("2025-12-28T10:00:00Z"));
    expect(before.partial).toBe(true);
    const after = await getWrapped(u, 2025, new Date("2026-01-02T10:00:00Z"));
    expect(after.partial).toBe(false);
    expect(after.end).toBe("2026-01-01T00:00:00.000Z");
  });

  it("serves a fresh current year without counting plays", async () => {
    const u = await user();
    await play(u, "2026-03-01T10:00:00Z");
    await getWrapped(u, 2026, NOW);
    const count = vi.spyOn(InfosModel, "countDocuments");
    await getWrapped(u, 2026, new Date(NOW.getTime() + HOUR));
    expect(count).not.toHaveBeenCalled();
    count.mockRestore();
  });

  it("stores nothing for an empty year", async () => {
    const u = await user();
    await expect(getWrapped(u, 2025, NOW)).rejects.toBeInstanceOf(NoPlaysError);
    expect(await WrappedCacheModel.countDocuments()).toBe(0);
  });
});
