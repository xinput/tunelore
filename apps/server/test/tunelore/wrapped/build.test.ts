import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import {
  AlbumModel,
  ArtistModel,
  TrackModel,
} from "../../../src/database/Models";
import type { User } from "../../../src/database/schemas/user";
import {
  buildWrapped,
  lateShare,
  peakHourOf,
} from "../../../src/tunelore/wrapped/build";
import { NoPlaysError } from "../../../src/tunelore/wrapped/types";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const NOW = new Date("2026-10-10T12:00:00Z");

function user(firstListenedAt?: Date): Promise<User> {
  return makeUser({
    settings: { timezone: "UTC", dateFormat: "default" } as User["settings"],
    firstListenedAt,
  });
}

async function play(u: User, id: string, artistId: string, iso: string, n = 1) {
  await playTrack(
    u._id as Types.ObjectId,
    id,
    artistId,
    Array.from(
      { length: n },
      (_, i) => new Date(new Date(iso).getTime() + i * 60_000),
    ),
  );
}

async function known(
  id: string,
  artistId: string,
  o: { releaseDate?: string; genres?: string[] } = {},
) {
  await TrackModel.create({
    id,
    name: `Song ${id}`,
    artists: [artistId],
    album: `album-${id}`,
  });
  if (o.releaseDate) {
    await AlbumModel.create({
      id: `album-${id}`,
      name: `Album ${id}`,
      release_date: o.releaseDate,
    });
  }
  if (!(await ArtistModel.exists({ id: artistId }))) {
    await ArtistModel.create({
      id: artistId,
      name: `Artist ${artistId}`,
      genres: o.genres ?? [],
    });
  }
}

describe("buildWrapped", () => {
  it("builds a full year", async () => {
    const u = await user(new Date("2024-01-01T00:00:00Z"));
    await known("t1", "a1", {
      releaseDate: "1990-05-01",
      genres: ["death metal", "metal"],
    });
    await known("t2", "a2", { releaseDate: "2010-05-01", genres: ["metal"] });
    await play(u, "t2", "a2", "2024-05-01T10:00:00Z");
    await play(u, "t1", "a1", "2025-03-02T22:00:00Z", 4);
    await play(u, "t1", "a1", "2025-06-02T10:00:00Z", 1);
    await play(u, "t2", "a2", "2025-06-03T10:00:00Z", 2);
    const d = await buildWrapped(u, 2025, NOW);
    expect(d.year).toBe(2025);
    expect(d.partial).toBe(false);
    expect(d.totalPlays).toBe(7);
    expect(d.totalMs).toBe(7 * 180_000);
    expect(d.topArtists[0]?.id).toBe("a1");
    expect(d.topArtistPeakMonth).toBe(3);
    expect(d.topSongs[0]).toEqual({
      id: "t1",
      name: "Song t1",
      artistName: "Artist a1",
      imageUrl: null,
      plays: 5,
      ms: 5 * 180_000,
    });
    expect(d.firstSong).toEqual({
      id: "t1",
      name: "Song t1",
      artistName: "Artist a1",
      imageUrl: null,
      playedAt: "2025-03-02T22:00:00.000Z",
      local: "2025-03-02 22:00",
    });
    expect(d.musicalAge).toEqual({ age: 45, previousAge: 30 });
    expect(d.genres?.top.map((g) => g.name)).toEqual(["metal", "death metal"]);
    expect(d.songFacts).toEqual([
      { id: "t1", fact: { kind: "firstMonth", month: 3 } },
      { id: "t2", fact: { kind: "total", plays: 2 } },
    ]);
    expect(d.distinctSongs).toBe(2);
    expect(d.distinctAlbums).toBe(2);
    expect(d.topAlbums.map((a) => a.id)).toEqual(["album-t1", "album-t2"]);
    expect(d.artistCards).toHaveLength(2);
    expect(d.artistCards[0]).toMatchObject({
      id: "a1",
      firstPlayedAt: "2025-03-02T22:00:00.000Z",
      firstPlayedLocal: "2025-03-02",
      days: 2,
      songs: 1,
    });
    expect(d.vibe).toBe("basementShow");
    expect(d.peakHour).toBe(22);
    expect(d.firstYear).toBe(false);
    expect(d.start).toBe("2024-12-31T23:59:59.999Z");
    expect(d.end).toBe("2026-01-01T00:00:00.000Z");
  });

  it("marks the current year partial", async () => {
    const u = await user(new Date("2026-01-05T00:00:00Z"));
    await play(u, "t1", "a1", "2026-02-01T10:00:00Z");
    const d = await buildWrapped(u, 2026, NOW);
    expect(d.partial).toBe(true);
    expect(d.end).toBe(NOW.toISOString());
  });

  it("previousYearMs is null without plays the year before", async () => {
    const u = await user(new Date("2025-01-05T00:00:00Z"));
    await play(u, "t1", "a1", "2026-02-01T10:00:00Z");
    expect((await buildWrapped(u, 2026, NOW)).previousYearMs).toBeNull();
    await play(u, "t1", "a1", "2025-02-01T10:00:00Z", 2);
    expect((await buildWrapped(u, 2026, NOW)).previousYearMs).toBe(360_000);
  });

  it("compares the current year with the same part of last year", async () => {
    const u = await user(new Date("2025-01-05T00:00:00Z"));
    await play(u, "t1", "a1", "2026-02-01T10:00:00Z");
    await play(u, "t1", "a1", "2025-02-01T10:00:00Z", 2); // before 10 Oct 2025: counts
    await play(u, "t1", "a1", "2025-11-01T10:00:00Z", 5); // after 10 Oct 2025: does not
    expect((await buildWrapped(u, 2026, NOW)).previousYearMs).toBe(360_000);
  });

  it("musical age of a partial year compares with all of last year", async () => {
    const u = await user(new Date("2025-01-05T00:00:00Z"));
    await known("t1", "a1", { releaseDate: "1990-05-01" });
    await known("t2", "a2", { releaseDate: "2010-05-01" });
    await play(u, "t1", "a1", "2026-02-01T10:00:00Z");
    await play(u, "t1", "a1", "2025-02-01T10:00:00Z"); // before 10 Oct 2025
    await play(u, "t2", "a2", "2025-11-01T10:00:00Z"); // after: still counts
    const d = await buildWrapped(u, 2026, NOW);
    expect(d.musicalAge).toEqual({ age: 52, previousAge: 41 });
  });

  it("first year has null newArtists", async () => {
    const u = await user(new Date("2026-01-05T00:00:00Z"));
    await play(u, "t1", "a1", "2026-02-01T10:00:00Z");
    const d = await buildWrapped(u, 2026, NOW);
    expect(d.firstYear).toBe(true);
    expect(d.newArtists).toBeNull();
    expect(d.bestNewFind).toBeNull();
  });

  it("throws NoPlaysError for an empty year", async () => {
    const u = await user(new Date("2024-01-01T00:00:00Z"));
    await expect(buildWrapped(u, 2025, NOW)).rejects.toBeInstanceOf(
      NoPlaysError,
    );
  });

  it("throws NoPlaysError when every play is blacklisted", async () => {
    const u = await user(new Date("2024-01-01T00:00:00Z"));
    await playTrack(
      u._id as Types.ObjectId,
      "t1",
      "a1",
      [new Date("2025-02-01T10:00:00Z")],
      { blacklistedBy: ["artist"] },
    );
    await expect(buildWrapped(u, 2025, NOW)).rejects.toBeInstanceOf(
      NoPlaysError,
    );
  });
});

describe("peakHourOf and lateShare", () => {
  it("peakHourOf picks the first maximum", () => {
    const h = Array.from({ length: 24 }, () => 0);
    h[9] = 5;
    h[22] = 5;
    expect(peakHourOf(h)).toBe(9);
  });

  it("lateShare counts plays from 20:00 to 03:59", () => {
    const p = Array.from({ length: 24 }, () => 0);
    p[20] = 1;
    p[3] = 1;
    p[4] = 1;
    p[12] = 1;
    expect(lateShare(p)).toBe(0.5);
    expect(lateShare(Array.from({ length: 24 }, () => 0))).toBe(0);
  });
});
