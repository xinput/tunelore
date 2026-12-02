import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { InfosModel } from "../../src/database/Models";
import {
  backfillPlayedMs,
  estimatePlayedMs,
  estimatePlayedRange,
} from "../../src/tunelore/playedTime";
import { useMemoryMongo } from "./helpers";

useMemoryMongo();

const owner = new Types.ObjectId();
const T0 = Date.parse("2026-05-01T10:00:00Z");
const at = (s: number) => new Date(T0 + s * 1000);

async function play(s: number, extra: Record<string, unknown> = {}) {
  await InfosModel.create({
    owner,
    id: `t${s}`,
    albumId: "al",
    primaryArtistId: "a",
    artistIds: ["a"],
    durationMs: 180_000,
    played_at: at(s),
    ...extra,
  });
}

async function msAt(s: number) {
  return (await InfosModel.findOne({ owner, played_at: at(s) }).lean())
    ?.msPlayed;
}

describe("estimatePlayedMs", () => {
  it("is the gap, between 30 s and the track length", () => {
    expect(estimatePlayedMs(180_000, 40_000)).toBe(40_000);
    expect(estimatePlayedMs(180_000, 3_600_000)).toBe(180_000);
    expect(estimatePlayedMs(180_000, 5_000)).toBe(30_000);
    expect(estimatePlayedMs(20_000, 5_000)).toBe(20_000);
  });

  it("is the track length without a play before", () => {
    expect(estimatePlayedMs(180_000, null)).toBe(180_000);
  });
});

describe("estimatePlayedRange", () => {
  it("estimates the range from the play before it and the play after it", async () => {
    await play(0);
    await play(180); // full play
    await play(1000); // skip at 0:40 -> the next one ends 40 s later
    await play(1040);
    await estimatePlayedRange(owner, at(180), at(1000));
    expect(await msAt(0)).toBeUndefined();
    expect(await msAt(180)).toBe(180_000);
    expect(await msAt(1000)).toBe(180_000);
    expect(await msAt(1040)).toBe(40_000);
  });

  it("keeps exact values and still uses them as the previous play", async () => {
    await play(0, { msPlayed: 12_345, msPlayedExact: true });
    await play(60);
    await estimatePlayedRange(owner, at(0), at(60));
    expect(await msAt(0)).toBe(12_345);
    expect(await msAt(60)).toBe(60_000);
  });
});

describe("backfillPlayedMs", () => {
  it("estimates plays without msPlayed and then has nothing to do", async () => {
    await play(0);
    await play(90);
    expect(await backfillPlayedMs()).toBe(2);
    expect(await msAt(0)).toBe(180_000);
    expect(await msAt(90)).toBe(90_000);
    expect(await backfillPlayedMs()).toBe(0);
  });
});
