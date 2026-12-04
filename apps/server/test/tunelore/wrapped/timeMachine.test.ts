import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import type { User } from "../../../src/database/schemas/user";
import {
  getTimeMachine,
  pickYearFact,
  type YearFactInput,
} from "../../../src/tunelore/wrapped/timeMachine";
import { addPlays, makeUser, playTrack, useMemoryMongo } from "../helpers";

let running = 0;
let maxRunning = 0;
vi.mock("../../../src/tunelore/wrapped/build", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../src/tunelore/wrapped/build")
    >();
  return {
    ...actual,
    buildWrapped: async (...args: Parameters<typeof actual.buildWrapped>) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      try {
        return await actual.buildWrapped(...args);
      } finally {
        running -= 1;
      }
    },
  };
});

useMemoryMongo();

const NOW = new Date("2026-10-10T12:00:00Z");

const base: YearFactInput = {
  topArtist: { name: "A", ms: 0 },
  topSong: null,
  topAlbum: null,
  bestNewFind: null,
  foundPlaysSince: null,
  topArtistPeak: false,
  topSongPlaysNow: 0,
  topArtistMsNow: 3_600_000,
};

describe("pickYearFact", () => {
  it("found at 500 plays, not at 499", () => {
    const c = { ...base, bestNewFind: { name: "N" } };
    expect(pickYearFact({ ...c, foundPlaysSince: 499 }, null).kind).toBe(
      "minutes",
    );
    expect(pickYearFact({ ...c, foundPlaysSince: 500 }, null)).toEqual({
      kind: "found",
      artistName: "N",
      playsSince: 500,
    });
  });

  it("peakYear when the year was the artist's biggest", () => {
    expect(
      pickYearFact(
        { ...base, topArtist: { name: "A", ms: 42 }, topArtistPeak: true },
        null,
      ),
    ).toEqual({ kind: "peakYear", artistName: "A", ms: 42 });
    expect(pickYearFact(base, null).kind).toBe("minutes");
  });

  it("loop at 60,000,000 ms, not below", () => {
    const song = (ms: number) => ({ name: "S", artistName: "A", ms });
    expect(
      pickYearFact({ ...base, topSong: song(59_999_999) }, null).kind,
    ).toBe("minutes");
    expect(pickYearFact({ ...base, topSong: song(60_000_000) }, null)).toEqual({
      kind: "loop",
      songName: "S",
      artistName: "A",
      ms: 60_000_000,
    });
  });

  it("album at 100 plays, not at 99", () => {
    const album = (plays: number) => ({ name: "Al", artistName: "A", plays });
    expect(pickYearFact({ ...base, topAlbum: album(99) }, null).kind).toBe(
      "minutes",
    );
    expect(pickYearFact({ ...base, topAlbum: album(100) }, null)).toEqual({
      kind: "album",
      albumName: "Al",
      artistName: "A",
      plays: 100,
    });
  });

  it("stillPlaying at 5 plays now, not at 4", () => {
    const c = { ...base, topSong: { name: "S", artistName: "A", ms: 1 } };
    expect(pickYearFact({ ...c, topSongPlaysNow: 4 }, null).kind).toBe(
      "minutes",
    );
    expect(pickYearFact({ ...c, topSongPlaysNow: 5 }, null)).toEqual({
      kind: "stillPlaying",
      songName: "S",
      playsNow: 5,
    });
  });

  it("faded under 3,600,000 ms now, not at it", () => {
    expect(
      pickYearFact({ ...base, topArtistMsNow: 3_600_000 }, null).kind,
    ).toBe("minutes");
    expect(pickYearFact({ ...base, topArtistMsNow: 3_599_999 }, null)).toEqual({
      kind: "faded",
      artistName: "A",
      msNow: 3_599_999,
    });
  });

  it("skips the kind the newer year used", () => {
    const c = {
      ...base,
      topArtistPeak: true,
      topAlbum: { name: "Al", artistName: "A", plays: 100 },
    };
    expect(pickYearFact(c, null).kind).toBe("peakYear");
    expect(pickYearFact(c, "peakYear").kind).toBe("album");
  });

  it("minutes is used even if the previous year used it", () => {
    expect(pickYearFact(base, "minutes")).toEqual({ kind: "minutes" });
  });
});

function user(first = 2014): Promise<User> {
  return makeUser({
    settings: { timezone: "UTC", dateFormat: "default" } as User["settings"],
    firstListenedAt: new Date(`${first}-01-01T00:00:00Z`),
  });
}

const play = (
  u: User,
  iso: string,
  track = "t1",
  artist = "a1",
  n = 1,
): Promise<void> =>
  playTrack(
    u._id as Types.ObjectId,
    track,
    artist,
    Array.from({ length: n }, (_, i) => new Date(Date.parse(iso) + i * 1000)),
  );

describe("getTimeMachine", () => {
  it("lists earlier years newest first", async () => {
    const u = await user();
    for (const y of [2023, 2024, 2025, 2026]) {
      await play(u, `${y}-03-01T10:00:00Z`);
    }
    const years = await getTimeMachine(u, 2026, NOW);
    expect(years.map((y) => y.year)).toEqual([2025, 2024, 2023]);
    expect(years[0]).toMatchObject({
      topArtist: { name: "Unknown" },
      topSong: { name: "Unknown" },
      ms: 180_000,
    });
  });

  it("caps at 10 years", async () => {
    const u = await user();
    for (let y = 2014; y <= 2025; y++) {
      await play(u, `${y}-03-01T10:00:00Z`);
    }
    const years = await getTimeMachine(u, 2026, NOW);
    expect(years.map((y) => y.year)).toEqual([
      2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016,
    ]);
  });

  it("skips years without plays", async () => {
    const u = await user();
    await play(u, "2022-03-01T10:00:00Z");
    await play(u, "2024-03-01T10:00:00Z");
    const years = await getTimeMachine(u, 2026, NOW);
    expect(years.map((y) => y.year)).toEqual([2024, 2022]);
  });

  it("is empty in the user's first year", async () => {
    const u = await user(2026);
    await play(u, "2026-03-01T10:00:00Z");
    expect(await getTimeMachine(u, 2026, NOW)).toEqual([]);
  });

  it("builds missing years one at a time", async () => {
    const u = await user();
    for (const y of [2021, 2022, 2023, 2024, 2025]) {
      await play(u, `${y}-03-01T10:00:00Z`);
    }
    running = 0;
    maxRunning = 0;
    await getTimeMachine(u, 2026, NOW);
    expect(maxRunning).toBe(1);
  });

  it("peakYear uses minutes per artist per local year over all history", async () => {
    const u = await user();
    await play(u, "2023-03-01T10:00:00Z", "t1", "a1", 2);
    await play(u, "2024-03-01T10:00:00Z", "t1", "a1", 5);
    await play(u, "2025-03-01T10:00:00Z", "t1", "a1", 1);
    const years = await getTimeMachine(u, 2026, NOW);
    expect(years.map((y) => y.fact.kind)).toEqual([
      "faded",
      "peakYear",
      "faded",
    ]);
    expect(years[1]!.fact).toMatchObject({ kind: "peakYear", ms: 900_000 });
    // A bigger later year takes the peak away.
    await play(u, "2026-03-01T10:00:00Z", "t1", "a1", 10);
    const later = await getTimeMachine(u, 2026, NOW);
    expect(later.map((y) => y.fact.kind)).not.toContain("peakYear");
  });

  it("stillPlaying and faded read the story year", async () => {
    const u = await user();
    await play(u, "2024-03-01T10:00:00Z", "t2", "a2", 1);
    await play(u, "2025-03-01T10:00:00Z", "t1", "a1", 3);
    await play(u, "2026-03-01T10:00:00Z", "t1", "a1", 5);
    await play(u, "2026-04-01T10:00:00Z", "t3", "a2", 2);
    const years = await getTimeMachine(u, 2026, NOW);
    expect(years.map((y) => y.fact)).toEqual([
      { kind: "stillPlaying", songName: "Unknown", playsNow: 5 },
      { kind: "faded", artistName: "Unknown", msNow: 360_000 },
    ]);
  });

  it("found counts plays from that year to the story year", async () => {
    const u = await user();
    await play(u, "2023-03-01T10:00:00Z", "t1", "a1", 1);
    await addPlays(
      u._id as Types.ObjectId,
      "a2",
      300,
      new Date("2024-02-01T10:00:00Z"),
    );
    await addPlays(
      u._id as Types.ObjectId,
      "a2",
      200,
      new Date("2025-02-01T10:00:00Z"),
    );
    const years = await getTimeMachine(u, 2026, NOW);
    expect(years.find((y) => y.year === 2024)?.fact).toMatchObject({
      kind: "found",
      playsSince: 500,
    });
  });
});
