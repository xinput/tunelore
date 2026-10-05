import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import {
  ArtistModel,
  InfosModel,
  TrackModel,
} from "../../../src/database/Models";
import type { SpotifyAlbumTrack } from "../../../src/tools/apis/spotifyApi";
import { ReleaseModel, WatchlistModel } from "../../../src/tunelore/models";
import {
  fallbackTracks,
  pickReleaseTrack,
  playedSince,
  releaseTracks,
  topArtistNames,
  topTracks,
} from "../../../src/tunelore/weekly/sources";
import { makeUser, releaseFixture, useMemoryMongo } from "../helpers";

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

async function known(
  id: string,
  title: string,
  artistId: string,
  artist: string,
) {
  await TrackModel.create({ id, name: title, artists: [artistId] });
  if (!(await ArtistModel.exists({ id: artistId }))) {
    await ArtistModel.create({ id: artistId, name: artist });
  }
}

async function play(
  owner: Types.ObjectId,
  id: string,
  artistId: string,
  times: Date[],
  extra: Record<string, unknown> = {},
) {
  await InfosModel.insertMany(
    times.map((played_at) => ({
      owner,
      id,
      albumId: `album-${id}`,
      primaryArtistId: artistId,
      artistIds: [artistId],
      durationMs: 180_000,
      played_at,
      ...extra,
    })),
  );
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

describe("pickReleaseTrack", () => {
  const intro = albumTrack("intro", "Intro", 30_000);
  it("prefers the title track", () => {
    const halo = albumTrack("halo", "Halo");
    expect(
      pickReleaseTrack({ title: "Halo (Deluxe)" }, [intro, halo])?.id,
    ).toBe("halo");
  });
  it("falls back to the first track longer than 60 s", () => {
    const song = albumTrack("song", "Song");
    expect(pickReleaseTrack({ title: "Album" }, [intro, song])?.id).toBe(
      "song",
    );
  });
  it("falls back to the first track", () => {
    expect(pickReleaseTrack({ title: "Album" }, [intro])?.id).toBe("intro");
  });
  it("returns undefined for an empty album", () => {
    expect(pickReleaseTrack({ title: "Album" }, [])).toBeUndefined();
  });
});

describe("releaseTracks", () => {
  it("returns one track per watched release of the last 7 days, newest first", async () => {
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
    const result = await releaseTracks(user._id, spotify, NOW, 15);
    expect(result.map((t) => t.id)).toEqual(["r-fri-t", "r-mon-t"]);
    expect(result[0]).toMatchObject({
      source: "release",
      uri: "spotify:track:r-fri-t",
      title: "Fri",
      artistName: "Artist",
    });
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
    const result = await releaseTracks(user._id, spotify, NOW, 15);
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
    expect(await releaseTracks(user._id, spotify, NOW, 1)).toHaveLength(1);
    expect(spotify.albumTracks).toHaveBeenCalledTimes(1);
  });

  it("returns nothing without a watchlist", async () => {
    const user = await makeUser();
    expect(
      await releaseTracks(user._id, { albumTracks: vi.fn() }, NOW, 15),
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

describe("topArtistNames", () => {
  it("returns the most played primary artists by name", async () => {
    const user = await makeUser();
    await known("t1", "One", "a1", "A1");
    await known("t2", "Two", "a2", "A2");
    await play(user._id, "t1", "a1", [daysAgo(1)]);
    await play(user._id, "t2", "a2", [daysAgo(1), daysAgo(20)]);
    await play(user._id, "t1", "a1", [daysAgo(40), daysAgo(41), daysAgo(42)]);
    expect(await topArtistNames(user._id, 28, 5, NOW)).toEqual(["A2", "A1"]);
    expect(await topArtistNames(user._id, 28, 1, NOW)).toEqual(["A2"]);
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
