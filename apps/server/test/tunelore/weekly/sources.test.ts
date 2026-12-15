import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { TrackModel } from "../../../src/database/Models";
import type { SpotifyAlbumTrack } from "../../../src/tools/apis/spotifyApi";
import { ReleaseModel, WatchlistModel } from "../../../src/tunelore/models";
import { updateSettings } from "../../../src/tunelore/settings";
import { artistKey } from "../../../src/tunelore/weekly/normalize";
import {
  fallbackTracks,
  knownArtistKeys,
  pickReleaseTracks,
  playedSince,
  releaseTracks,
  topArtists,
  topTracks,
} from "../../../src/tunelore/weekly/sources";
import {
  knownTrack as known,
  makeUser,
  playTrack as play,
  releaseFixture,
  useMemoryMongo,
} from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

const NOW = new Date(2026, 9, 9, 6, 15); // Friday
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);

function albumTrack(
  id: string,
  name: string,
  durationMs = 200_000,
  artist = "Artist",
): SpotifyAlbumTrack {
  return {
    id,
    name,
    duration_ms: durationMs,
    uri: `spotify:track:${id}`,
    artists: [{ id: artist.toLowerCase(), name: artist }],
  };
}

function watch(userId: Types.ObjectId, ids: string[]) {
  return WatchlistModel.create({
    userId,
    followedIds: ids,
    playedIds: [],
    names: {},
    updatedAt: NOW,
  });
}

const RANDOM = () => 0;

/** `n` album tracks named "<prefix> 1" .. "<prefix> n". */
function album(prefix: string, n: number): SpotifyAlbumTrack[] {
  return Array.from({ length: n }, (_, i) =>
    albumTrack(`${prefix}-${i + 1}`, `${prefix} ${i + 1}`),
  );
}

describe("pickReleaseTracks", () => {
  const intro = albumTrack("intro", "Intro", 30_000);
  it("puts the title track first", () => {
    const tracks = [intro, ...album("t", 6), albumTrack("halo", "Halo")];
    const picked = pickReleaseTracks(
      { title: "Halo (Deluxe)" },
      tracks,
      RANDOM,
    );
    expect(picked[0]?.id).toBe("halo");
  });

  it("takes 3 tracks at the low end of the random range", () => {
    expect(
      pickReleaseTracks({ title: "Album" }, album("t", 10), () => 0),
    ).toHaveLength(3);
  });

  it("takes 4 tracks at the high end of the random range", () => {
    expect(
      pickReleaseTracks({ title: "Album" }, album("t", 10), () => 0.99),
    ).toHaveLength(4);
  });

  it("picks different tracks for different random sources", () => {
    const tracks = album("t", 12);
    const a = pickReleaseTracks({ title: "Album" }, tracks, () => 0.1);
    const b = pickReleaseTracks({ title: "Album" }, tracks, () => 0.9);
    expect(a.map((t) => t.id)).not.toEqual(b.map((t) => t.id));
  });

  it("leaves out tracks under 60 s while longer ones are left", () => {
    const picked = pickReleaseTracks(
      { title: "Album" },
      [intro, ...album("t", 4)],
      RANDOM,
    );
    expect(picked.map((t) => t.id)).not.toContain("intro");
  });

  it("falls back to short tracks when the release has nothing longer", () => {
    const tracks = [intro, albumTrack("skit", "Skit", 20_000)];
    expect(
      pickReleaseTracks({ title: "Album" }, tracks, RANDOM).map((t) => t.id),
    ).toEqual(expect.arrayContaining(["intro", "skit"]));
  });

  it("returns every track of a release shorter than the pick count", () => {
    const single = album("s", 2);
    expect(pickReleaseTracks({ title: "Single" }, single, RANDOM)).toHaveLength(
      2,
    );
  });

  it("returns nothing for an empty album", () => {
    expect(pickReleaseTracks({ title: "Album" }, [], RANDOM)).toEqual([]);
  });
});

describe("releaseTracks", () => {
  it("returns tracks of each watched release of the last 7 days, newest first", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r-old", { artistId: "a", releaseDate: "2026-09-20" }),
      releaseFixture("r-mon", {
        artistId: "a",
        releaseDate: "2026-10-05",
        title: "Mon",
      }),
      releaseFixture("r-fri", {
        artistId: "a",
        releaseDate: "2026-10-09",
        title: "Fri",
      }),
      releaseFixture("r-other", { artistId: "b", releaseDate: "2026-10-09" }),
    ]);
    const spotify = {
      albumTracks: vi.fn(async (id: string) => [
        albumTrack(`${id}-t`, id === "r-fri" ? "Fri" : "Mon"),
      ]),
    };
    const result = await releaseTracks(user._id, spotify, NOW, 15, RANDOM);
    expect(result.map((t) => t.id)).toEqual(["r-fri-t", "r-mon-t"]);
    expect(result[0]).toMatchObject({
      source: "release",
      uri: "spotify:track:r-fri-t",
      title: "Fri",
      artistName: "Artist",
    });
  });

  it("counts year and year-month release dates as recent", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r-month", { artistId: "a", releaseDate: "2026-10" }),
      releaseFixture("r-year", { artistId: "a", releaseDate: "2026" }),
      releaseFixture("r-old", { artistId: "a", releaseDate: "2026-09" }),
    ]);
    const spotify = {
      albumTracks: vi.fn(async (id: string) => [albumTrack(`${id}-t`, id)]),
    };
    const result = await releaseTracks(user._id, spotify, NOW, 15, RANDOM);
    expect(result.map((t) => t.id).sort()).toEqual(["r-month-t", "r-year-t"]);
  });

  it("takes 3 to 4 tracks per release, round-robin over the releases", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-10-09" }),
      releaseFixture("r2", { artistId: "a", releaseDate: "2026-10-08" }),
    ]);
    const spotify = { albumTracks: vi.fn(async (id: string) => album(id, 10)) };
    const result = await releaseTracks(user._id, spotify, NOW, 15, RANDOM);
    const releaseOf = result.map((t) => t.id.split("-")[0]);
    expect(releaseOf).toEqual(["r1", "r2", "r1", "r2", "r1", "r2"]);
    expect(new Set(result.map((t) => t.id)).size).toBe(result.length);
  });

  it("gives every release a track before any gets a second one", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-10-09" }),
      releaseFixture("r2", { artistId: "a", releaseDate: "2026-10-08" }),
      releaseFixture("r3", { artistId: "a", releaseDate: "2026-10-07" }),
    ]);
    const spotify = { albumTracks: vi.fn(async (id: string) => album(id, 10)) };
    const result = await releaseTracks(user._id, spotify, NOW, 3, RANDOM);
    expect(result.map((t) => t.id.split("-")[0])).toEqual(["r1", "r2", "r3"]);
  });

  it("leaves out last week's release day, which the previous build used", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r-last-fri", {
        artistId: "a",
        releaseDate: "2026-10-02",
      }),
      releaseFixture("r-sat", { artistId: "a", releaseDate: "2026-10-03" }),
    ]);
    const spotify = {
      albumTracks: vi.fn(async (id: string) => [albumTrack(`${id}-t`, "x")]),
    };
    const result = await releaseTracks(user._id, spotify, NOW, 15, RANDOM);
    expect(result.map((t) => t.id)).toEqual(["r-sat-t"]);
  });

  it("skips a release whose album tracks call fails", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-10-09" }),
      releaseFixture("r2", { artistId: "a", releaseDate: "2026-10-08" }),
    ]);
    const spotify = {
      albumTracks: vi
        .fn()
        .mockRejectedValueOnce(new Error("boom"))
        .mockResolvedValueOnce([albumTrack("t2", "Song")]),
    };
    const result = await releaseTracks(user._id, spotify, NOW, 15, RANDOM);
    expect(result.map((t) => t.id)).toEqual(["t2"]);
  });

  it("stops at the limit", async () => {
    const user = await makeUser();
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-10-09" }),
      releaseFixture("r2", { artistId: "a", releaseDate: "2026-10-08" }),
    ]);
    const spotify = {
      albumTracks: vi.fn(async (id: string) => [albumTrack(`${id}-t`, "x")]),
    };
    expect(await releaseTracks(user._id, spotify, NOW, 1, RANDOM)).toHaveLength(
      1,
    );
    expect(spotify.albumTracks).toHaveBeenCalledTimes(1);
  });

  it("returns nothing without a watchlist", async () => {
    const user = await makeUser();
    expect(
      await releaseTracks(user._id, { albumTracks: vi.fn() }, NOW, 15, RANDOM),
    ).toEqual([]);
  });
});

describe("topTracks", () => {
  it("ranks by plays in the last 7 days, ties by latest play", async () => {
    const user = await makeUser();
    await known("t1", "One", "a1", "A1");
    await known("t2", "Two", "a2", "A2");
    await known("t3", "Three", "a1", "A1");
    await play(user._id, "t1", "a1", [daysAgo(1), daysAgo(2)]);
    await play(user._id, "t2", "a2", [daysAgo(1), daysAgo(3), daysAgo(4)]);
    await play(user._id, "t3", "a1", [daysAgo(0.5), daysAgo(5)]);
    await play(user._id, "t1", "a1", [daysAgo(8), daysAgo(9), daysAgo(10)]);
    const result = await topTracks(user._id, NOW, 20);
    expect(result.map((t) => t.id)).toEqual(["t2", "t3", "t1"]);
    expect(result[0]).toEqual({
      id: "t2",
      uri: "spotify:track:t2",
      artistName: "A2",
      title: "Two",
      source: "top",
    });
  });

  it("skips plays whose track or artist metadata is missing", async () => {
    const user = await makeUser();
    await known("t1", "One", "a1", "A1");
    await TrackModel.create({ id: "t2", name: "Two", artists: ["ghost"] });
    await play(user._id, "t1", "a1", [daysAgo(1)]);
    await play(user._id, "t2", "ghost", [daysAgo(1), daysAgo(2)]);
    await play(user._id, "t3", "a1", [daysAgo(1), daysAgo(2)]);
    expect((await topTracks(user._id, NOW, 20)).map((t) => t.id)).toEqual([
      "t1",
    ]);
  });

  it("ignores blacklisted plays and other users", async () => {
    const user = await makeUser();
    const other = await makeUser();
    await known("t1", "One", "a1", "A1");
    await play(user._id, "t1", "a1", [daysAgo(1)], {
      blacklistedBy: ["artist"],
    });
    await play(other._id, "t1", "a1", [daysAgo(1)]);
    expect(await topTracks(user._id, NOW, 20)).toEqual([]);
  });

  it("stops at the limit", async () => {
    const user = await makeUser();
    await known("t1", "One", "a1", "A1");
    await known("t2", "Two", "a1", "A1");
    await play(user._id, "t1", "a1", [daysAgo(1)]);
    await play(user._id, "t2", "a1", [daysAgo(1)]);
    expect(await topTracks(user._id, NOW, 1)).toHaveLength(1);
  });
});

describe("topArtists", () => {
  it("returns the most played primary artists with play counts", async () => {
    const user = await makeUser();
    await known("t1", "One", "a1", "A1");
    await known("t2", "Two", "a2", "A2");
    await play(user._id, "t1", "a1", [daysAgo(1)]);
    await play(user._id, "t2", "a2", [daysAgo(1), daysAgo(20)]);
    await play(user._id, "t1", "a1", [daysAgo(40), daysAgo(41), daysAgo(42)]);
    expect(await topArtists(user._id, 28, 5, NOW)).toEqual([
      { name: "A2", plays: 2 },
      { name: "A1", plays: 1 },
    ]);
    expect(await topArtists(user._id, 28, 1, NOW)).toEqual([
      { name: "A2", plays: 2 },
    ]);
  });
});

describe("knownArtistKeys", () => {
  it("holds artists at the Radar threshold within the window, and blacklisted ones", async () => {
    const user = await makeUser({
      settings: { dateFormat: "default", blacklistedArtists: ["d"] } as never,
    });
    await updateSettings(user._id, {
      scope: { playThreshold: 3, windowDays: 180 },
    });
    await known("ta", "A song", "a", "Of Mice & Men");
    await known("tb", "B song", "b", "B");
    await known("tc", "C song", "c", "C");
    await known("td", "D song", "d", "D");
    await play(user._id, "ta", "a", [daysAgo(10), daysAgo(11), daysAgo(12)]);
    await play(user._id, "tb", "b", [daysAgo(10), daysAgo(11)]);
    await play(user._id, "tc", "c", [daysAgo(200), daysAgo(201), daysAgo(202)]);
    const keys = await knownArtistKeys(user._id, NOW);
    expect(keys.has(artistKey("Of Mice and Men"))).toBe(true);
    expect(keys.has(artistKey("B"))).toBe(false);
    expect(keys.has(artistKey("C"))).toBe(false);
    expect(keys.has(artistKey("D"))).toBe(true);
  });
});

describe("playedSince", () => {
  it("returns ids and artist+title keys of the window", async () => {
    const user = await makeUser();
    await known("t1", "One (Live)", "a1", "Beyoncé");
    await known("t2", "Two", "a1", "Beyoncé");
    await play(user._id, "t1", "a1", [daysAgo(10)]);
    await play(user._id, "t2", "a1", [daysAgo(100)]);
    const played = await playedSince(user._id, 90, NOW);
    expect([...played.ids]).toEqual(["t1"]);
    expect([...played.keys]).toEqual(["beyonce|one"]);
  });
});

describe("fallbackTracks", () => {
  it("lists forgotten favourites first, then unplayed Radar tracks (max 2 per release)", async () => {
    const user = await makeUser();
    await known("fav", "Fav", "a1", "A1");
    await known("recent", "Recent", "a1", "A1");
    await known("few", "Few", "a1", "A1");
    await play(user._id, "fav", "a1", [daysAgo(60), daysAgo(61), daysAgo(62)]);
    await play(user._id, "recent", "a1", [
      daysAgo(10),
      daysAgo(61),
      daysAgo(62),
    ]);
    await play(user._id, "few", "a1", [daysAgo(60), daysAgo(61)]);
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-09-01" }),
      releaseFixture("r-old", { artistId: "a", releaseDate: "2026-05-01" }),
    ]);
    const spotify = {
      albumTracks: vi.fn(async () => [
        albumTrack("fav", "Fav"),
        albumTrack("n1", "New 1"),
        albumTrack("n2", "New 2"),
        albumTrack("n3", "New 3"),
      ]),
    };
    const result = await fallbackTracks(user._id, spotify, NOW, 10);
    expect(result.map((t) => t.id)).toEqual(["fav", "n1", "n2"]);
    expect(result.every((t) => t.source === "fallback")).toBe(true);
    expect(spotify.albumTracks).toHaveBeenCalledTimes(1);
  });

  it("does not call Spotify once forgotten favourites reach the limit", async () => {
    const user = await makeUser();
    await known("fav", "Fav", "a1", "A1");
    await play(user._id, "fav", "a1", [daysAgo(60), daysAgo(61), daysAgo(62)]);
    await watch(user._id, ["a"]);
    await ReleaseModel.insertMany([
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-09-01" }),
    ]);
    const spotify = { albumTracks: vi.fn() };
    expect(
      (await fallbackTracks(user._id, spotify, NOW, 1)).map((t) => t.id),
    ).toEqual(["fav"]);
    expect(spotify.albumTracks).not.toHaveBeenCalled();
  });
});
