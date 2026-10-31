import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import {
  ConcertEventModel,
  ConcertModel,
  SettingsModel,
} from "../../../src/tunelore/models";
import {
  getSettings,
  settingsPatchSchema,
} from "../../../src/tunelore/settings";
import { useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

describe("concert models", () => {
  it("rejects a second event with the same key", async () => {
    await ConcertEventModel.create(eventDoc("eventim:1"));
    await expect(
      ConcertEventModel.create(eventDoc("eventim:1")),
    ).rejects.toThrow(/duplicate key/);
  });

  it("allows repeats with different start dates but not the same one", async () => {
    const userId = new Types.ObjectId();
    const entry = (startDate: Date | null) => ({
      userId,
      eventKey: "eventim:1",
      status: "completed" as const,
      startDate,
    });
    await ConcertModel.create(entry(new Date("2026-01-29T19:00:00Z")));
    await ConcertModel.create(entry(new Date("2026-02-01T19:00:00Z")));
    await expect(
      ConcertModel.create(entry(new Date("2026-01-29T19:00:00Z"))),
    ).rejects.toThrow(/duplicate key/);
  });

  it("defaults a new event's lists and flags", async () => {
    const e = await ConcertEventModel.create(eventDoc("eventim:2"));
    expect(e.hiddenVenues).toEqual([]);
    expect(e.eventimListed).toBe(true);
    expect(e.posterId).toBeNull();
    expect(e.setlists).toEqual({});
  });
});

describe("concert settings", () => {
  it("defaults the concerts block", async () => {
    const s = await getSettings(new Types.ObjectId());
    expect(s.concerts).toEqual({
      setlistfmUsername: null,
      setlistfmAuto: false,
      setlistfmLastImportAt: null,
    });
  });

  it("fills the concerts block for settings saved before it existed", async () => {
    const userId = new Types.ObjectId();
    await SettingsModel.collection.insertOne({ userId });
    const s = await getSettings(userId);
    expect(s.concerts.setlistfmAuto).toBe(false);
  });

  it("accepts a concerts patch", () => {
    const r = settingsPatchSchema.safeParse({
      concerts: { setlistfmUsername: "example-user", setlistfmAuto: true },
    });
    expect(r.success).toBe(true);
  });
});
