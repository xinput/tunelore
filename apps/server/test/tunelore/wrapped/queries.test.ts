import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import {
  AlbumModel,
  ArtistModel,
  TrackModel,
} from "../../../src/database/Models";
import { FEATURED_ARTIST_WEIGHT } from "../../../src/database/queries/statsTools";
import type { User } from "../../../src/database/schemas/user";
import {
  artistCards,
  topAlbums,
} from "../../../src/tunelore/wrapped/albumsArtists";
import { yearRange } from "../../../src/tunelore/wrapped/period";
import {
  discovery,
  distinctCounts,
  era,
  firstSong,
  genres,
  hours,
  peakMonthOf,
  pickImage,
  topArtists,
  topSongs,
  totals,
} from "../../../src/tunelore/wrapped/queries";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const TZ = "Europe/Berlin";
const NOW = new Date("2026-10-10T12:00:00Z");

function berlinUser(): Promise<User> {
  return makeUser({
    settings: { timezone: TZ, dateFormat: "default" } as User["settings"],
  });
}

const range = (year: number) => yearRange(year, TZ, NOW);

/** Track, album and artist documents, like the importer caches them. */
async function song(
  id: string,
  artistId: string,
  o: {
    releaseDate?: string;
    albumImages?: { url: string; width: number; height: number }[];
  } = {},
) {
  await TrackModel.create({
    id,
    name: `Song ${id}`,
    artists: [artistId],
    album: `album-${id}`,
  });
  await AlbumModel.create({
    id: `album-${id}`,
    name: `Album ${id}`,
    release_date: o.releaseDate ?? "2020-01-01",
    images: o.albumImages ?? [
      { url: `big-${id}`, width: 640, height: 640 },
      { url: `mid-${id}`, width: 300, height: 300 },
      { url: `small-${id}`, width: 64, height: 64 },
    ],
  });
  if (!(await ArtistModel.exists({ id: artistId }))) {
    await ArtistModel.create({
      id: artistId,
      name: `Artist ${artistId}`,
      images: [{ url: `img-${artistId}`, width: 320, height: 320 }],
    });
  }
}

const at = (iso: string, n = 1) =>
  Array.from(
    { length: n },
    (_, i) => new Date(new Date(iso).getTime() + i * 60_000),
  );

async function play(
  user: User,
  id: string,
  artistId: string,
  iso: string,
  n = 1,
  extra: Record<string, unknown> = {},
) {
  await playTrack(user._id as Types.ObjectId, id, artistId, at(iso, n), extra);
}

describe("totals", () => {
  it("counts plays and ms per month in the user's timezone", async () => {
    const user = await berlinUser();
    // 23:30 UTC on New Year's Eve is 00:30 on 1 January in Berlin.
    await play(user, "t1", "a1", "2025-12-31T23:30:00Z");
    await play(user, "t1", "a1", "2026-03-05T10:00:00Z", 2);
    const r = range(2026);
    const t = await totals(user, r.start, r.end);
    expect(t.plays).toBe(3);
    expect(t.ms).toBe(3 * 180_000);
    expect(t.monthMs).toHaveLength(12);
    expect(t.monthMs[0]).toBe(180_000);
    expect(t.monthMs[2]).toBe(360_000);
    const r25 = range(2025);
    expect((await totals(user, r25.start, r25.end)).plays).toBe(0);
  });

  it("excludes blacklisted plays", async () => {
    const user = await berlinUser();
    await play(user, "t1", "a1", "2026-03-05T10:00:00Z", 2, {
      blacklistedBy: ["artist"],
    });
    const r = range(2026);
    expect((await totals(user, r.start, r.end)).plays).toBe(0);
  });
});

describe("top lists", () => {
  it("topArtists ranks by plays then id and sums ms", async () => {
    const user = await berlinUser();
    await song("t1", "b");
    await song("t2", "a");
    await song("t3", "c");
    await play(user, "t1", "b", "2026-02-01T10:00:00Z", 3);
    await play(user, "t2", "a", "2026-02-02T10:00:00Z", 3);
    await play(user, "t3", "c", "2026-02-03T10:00:00Z", 1);
    const r = range(2026);
    const list = await topArtists(user, r.start, r.end, 2);
    expect(list).toEqual([
      { id: "a", name: "Artist a", imageUrl: "img-a", plays: 3, ms: 540_000 },
      { id: "b", name: "Artist b", imageUrl: "img-b", plays: 3, ms: 540_000 },
    ]);
  });

  it("topSongs returns name, artist name and album image", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a2");
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z", 2);
    await play(user, "t2", "a2", "2026-02-01T11:00:00Z", 5);
    const r = range(2026);
    const list = await topSongs(user, r.start, r.end, 5);
    expect(list[0]).toEqual({
      id: "t2",
      name: "Song t2",
      artistId: "a2",
      artistName: "Artist a2",
      imageUrl: "mid-t2",
      plays: 5,
      ms: 5 * 180_000,
    });
    expect(list.map((s) => s.id)).toEqual(["t2", "t1"]);
  });

  it("missing track, album or artist documents keep the play with name Unknown", async () => {
    const user = await berlinUser();
    await play(user, "ghost", "nobody", "2026-02-01T10:00:00Z", 4);
    const r = range(2026);
    expect((await totals(user, r.start, r.end)).plays).toBe(4);
    const [s] = await topSongs(user, r.start, r.end, 5);
    expect(s).toMatchObject({
      id: "ghost",
      name: "Unknown",
      artistName: "Unknown",
      imageUrl: null,
      plays: 4,
    });
    const [a] = await topArtists(user, r.start, r.end, 5);
    expect(a).toMatchObject({ id: "nobody", name: "Unknown", imageUrl: null });
  });
});

describe("peakMonthOf and hours", () => {
  it("peakMonthOf returns the month with most plays of that artist", async () => {
    const user = await berlinUser();
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z", 1);
    await play(user, "t1", "a1", "2026-05-01T10:00:00Z", 3);
    await play(user, "t2", "a2", "2026-07-01T10:00:00Z", 9);
    const r = range(2026);
    expect(await peakMonthOf(user, r.start, r.end, "a1")).toBe(5);
  });

  it("hours buckets by local hour", async () => {
    const user = await berlinUser();
    // 21:00 UTC in March is 22:00 in Berlin (CET).
    await play(user, "t1", "a1", "2026-03-05T21:00:00Z", 2);
    const r = range(2026);
    const h = await hours(user, r.start, r.end);
    expect(h.hourMs).toHaveLength(24);
    expect(h.hourMs[22]).toBe(360_000);
    expect(h.hourPlays[22]).toBe(2);
    expect(h.hourPlays[21]).toBe(0);
  });
});

describe("discovery", () => {
  it("counts artists first played this year as new and picks the most played as best new find", async () => {
    const user = await berlinUser();
    await song("old", "veteran");
    await song("n1", "fresh1");
    await song("n2", "fresh2");
    await play(user, "old", "veteran", "2025-06-01T10:00:00Z");
    await play(user, "old", "veteran", "2026-02-01T10:00:00Z", 9);
    await play(user, "n1", "fresh1", "2026-03-01T10:00:00Z", 2);
    await play(user, "n2", "fresh2", "2026-04-01T10:00:00Z", 5);
    const r = range(2026);
    const d = await discovery(user, r.start, r.end, true);
    expect(d.distinctArtists).toBe(3);
    expect(d.newArtists).toBe(2);
    expect(d.bestNewFind).toMatchObject({
      id: "fresh2",
      name: "Artist fresh2",
      imageUrl: "img-fresh2",
      plays: 5,
    });
    expect(d.bestNewFind?.firstPlayedAt.toISOString()).toBe(
      "2026-04-01T10:00:00.000Z",
    );
  });

  it("withNew false returns nulls", async () => {
    const user = await berlinUser();
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z");
    const r = range(2026);
    expect(await discovery(user, r.start, r.end, false)).toEqual({
      distinctArtists: 1,
      newArtists: null,
      bestNewFind: null,
    });
  });
});

describe("era", () => {
  it("ignores 0000 and future release years", async () => {
    const user = await berlinUser();
    await song("s2020", "a", { releaseDate: "2021-05-01" });
    await song("s2010", "a", { releaseDate: "2014" });
    await song("zero", "a", { releaseDate: "0000" });
    await song("future", "a", { releaseDate: "2031-01-01" });
    await play(user, "s2020", "a", "2026-02-01T10:00:00Z", 1);
    await play(user, "s2010", "a", "2026-02-01T11:00:00Z", 3);
    await play(user, "zero", "a", "2026-02-01T12:00:00Z", 5);
    await play(user, "future", "a", "2026-02-01T13:00:00Z", 5);
    const r = range(2026);
    const e = await era(user, r.start, r.end, 2026);
    expect(e?.decades).toEqual([
      { label: "2020s", share: 0.25 },
      { label: "2010s", share: 0.75 },
    ]);
    expect(e?.averageYear).toBe(2016);
    expect(e?.shareThisYear).toBe(0);
  });

  it("puts old songs in older, counts this year's releases and sums to 1", async () => {
    const user = await berlinUser();
    await song("new", "a", { releaseDate: "2026-02-01" });
    await song("old", "a", { releaseDate: "1975-01-01" });
    await song("nineties", "a", { releaseDate: "1994-01-01" });
    await play(user, "new", "a", "2026-03-01T10:00:00Z", 1);
    await play(user, "old", "a", "2026-03-01T11:00:00Z", 1);
    await play(user, "nineties", "a", "2026-03-01T12:00:00Z", 1);
    const r = range(2026);
    const e = await era(user, r.start, r.end, 2026);
    expect(e?.decades.map((d) => d.label)).toEqual(["2020s", "1990s", "older"]);
    expect(e?.decades.reduce((s, d) => s + d.share, 0)).toBeCloseTo(1);
    expect(e?.shareThisYear).toBeCloseTo(1 / 3);
  });

  it("is null without usable years", async () => {
    const user = await berlinUser();
    await song("zero", "a", { releaseDate: "0000" });
    await play(user, "zero", "a", "2026-02-01T12:00:00Z");
    const r = range(2026);
    expect(await era(user, r.start, r.end, 2026)).toBeNull();
  });
});

describe("pickImage", () => {
  it("picks the smallest image of at least 300 px", () => {
    expect(
      pickImage([
        { url: "big", width: 640 },
        { url: "mid", width: 300 },
        { url: "small", width: 64 },
      ]),
    ).toBe("mid");
  });

  it("falls back to the largest, then null", () => {
    expect(
      pickImage([
        { url: "a", width: 64 },
        { url: "b", width: 160 },
      ]),
    ).toBe("b");
    expect(pickImage([])).toBeNull();
    expect(pickImage(undefined)).toBeNull();
  });
});

describe("firstSong", () => {
  it("returns the earliest play in the local year", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a1");
    await play(user, "t2", "a1", "2026-01-02T10:00:00Z");
    await play(user, "t1", "a1", "2025-12-31T23:30:00Z");
    const r = range(2026);
    const first = await firstSong(user, r.start, r.end);
    expect(first?.id).toBe("t1");
    expect(first?.playedAt.toISOString()).toBe("2025-12-31T23:30:00.000Z");
    expect(first?.local).toBe("2026-01-01 00:30");
    expect(first?.artistName).toBe("Artist a1");
    expect(first?.imageUrl).toBe("mid-t1");
  });

  it("skips blacklisted plays", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a1");
    await play(user, "t1", "a1", "2025-12-31T23:30:00Z", 1, {
      blacklistedBy: ["artist"],
    });
    await play(user, "t2", "a1", "2026-01-02T10:00:00Z");
    const r = range(2026);
    expect((await firstSong(user, r.start, r.end))?.id).toBe("t2");
  });
});

describe("distinctCounts", () => {
  it("counts tracks and albums once", async () => {
    const user = await berlinUser();
    await song("a", "a1");
    await song("b", "a1");
    await play(user, "a", "a1", "2026-02-01T10:00:00Z", 3);
    await play(user, "b", "a1", "2026-02-02T10:00:00Z");
    const r = range(2026);
    expect(await distinctCounts(user, r.start, r.end)).toEqual({
      songs: 2,
      albums: 2,
    });
  });
});

describe("genres", () => {
  const withGenres = (id: string, g: string[]) =>
    ArtistModel.updateOne({ id }, { genres: g });

  it("splits a play across the artist's genres", async () => {
    const user = await berlinUser();
    await song("t1", "a");
    await song("t2", "b");
    await withGenres("a", ["metalcore", "post-hardcore"]);
    await withGenres("b", ["pop rock"]);
    await play(user, "t1", "a", "2026-03-05T10:00:00Z", 2);
    await play(user, "t2", "b", "2026-03-06T10:00:00Z", 2);
    const r = range(2026);
    const g = await genres(user, r.start, r.end, 4);
    expect(g!.distinct).toBe(3);
    expect(g!.top).toEqual([
      { name: "pop rock", share: 0.5 },
      { name: "metalcore", share: 0.25 },
      { name: "post-hardcore", share: 0.25 },
    ]);
    expect(g!.top.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
  });

  it("is null below 50 % coverage", async () => {
    const user = await berlinUser();
    await song("t1", "a");
    await song("t2", "b");
    await withGenres("a", ["rock"]);
    await play(user, "t1", "a", "2026-03-05T10:00:00Z", 2);
    await play(user, "t2", "b", "2026-03-06T10:00:00Z", 3);
    const r = range(2026);
    expect(await genres(user, r.start, r.end, 5)).toBeNull();
  });

  it("featured credits weigh less", async () => {
    const user = await berlinUser();
    await song("t1", "a");
    await song("f", "f");
    await withGenres("a", ["rock"]);
    await withGenres("f", ["jazz"]);
    await play(user, "t1", "a", "2026-03-05T10:00:00Z", 2, {
      artistIds: ["a", "f"],
    });
    const r = range(2026);
    const g = await genres(user, r.start, r.end, 2);
    const total = 1 + FEATURED_ARTIST_WEIGHT;
    expect(g!.top.map((x) => x.name)).toEqual(["rock", "jazz"]);
    expect(g!.top[0]!.share).toBeCloseTo(1 / total);
    expect(g!.top[1]!.share).toBeCloseTo(FEATURED_ARTIST_WEIGHT / total);
  });

  it("sorts ties by name and keeps the top 5", async () => {
    const user = await berlinUser();
    await song("t1", "a");
    await withGenres("a", ["g", "f", "e", "d", "c", "b", "a"]);
    await play(user, "t1", "a", "2026-03-05T10:00:00Z");
    const r = range(2026);
    const g = await genres(user, r.start, r.end, 1);
    expect(g!.distinct).toBe(7);
    expect(g!.top.map((x) => x.name)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("topAlbums", () => {
  const dayN = (n: number) =>
    new Date(Date.UTC(2026, 0, 1, 10) + n * 86_400_000).toISOString();

  /** Sets the album's primary artist, which `song` leaves empty. */
  const credit = (id: string, artistId: string) =>
    AlbumModel.updateOne({ id: `album-${id}` }, { artists: [artistId] });

  it("ranks by plays, ties by id", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a1");
    await song("t3", "a1");
    await credit("t2", "a1");
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z", 2);
    await play(user, "t2", "a1", "2026-02-02T10:00:00Z", 2);
    await play(user, "t3", "a1", "2026-02-03T10:00:00Z", 5);
    const r = range(2026);
    const list = await topAlbums(user, r.start, r.end, 3);
    expect(list.map((a) => a.id)).toEqual(["album-t3", "album-t1", "album-t2"]);
    expect(list[2]).toMatchObject({
      name: "Album t2",
      artistName: "Artist a1",
      imageUrl: "mid-t2",
      plays: 2,
      ms: 360_000,
      days: 1,
    });
    expect(list[1]!.artistName).toBe("Unknown");
  });

  it("#1 fact is days when played on 30+ local days", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    for (let n = 0; n < 30; n++) {
      await play(user, "t1", "a1", dayN(n));
    }
    const r = range(2026);
    const [a] = await topAlbums(user, r.start, r.end, 1);
    expect(a!.days).toBe(30);
    expect(a!.fact).toEqual({ kind: "days", days: 30 });
  });

  it("#1 fact is minutes below 30 days", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    for (let n = 0; n < 29; n++) {
      await play(user, "t1", "a1", dayN(n));
    }
    const r = range(2026);
    const [a] = await topAlbums(user, r.start, r.end, 1);
    expect(a!.fact).toEqual({ kind: "minutes", ms: 29 * 180_000 });
  });

  it("only #1 has a fact", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a1");
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z", 2);
    await play(user, "t2", "a1", "2026-02-02T10:00:00Z", 1);
    const r = range(2026);
    const list = await topAlbums(user, r.start, r.end, 5);
    expect(list.map((a) => a.fact !== null)).toEqual([true, false]);
  });

  it("returns fewer than nb when the year has fewer albums", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z");
    const r = range(2026);
    expect(await topAlbums(user, r.start, r.end, 5)).toHaveLength(1);
  });
});

describe("artistCards", () => {
  it("counts featured credits", async () => {
    const user = await berlinUser();
    await song("t1", "main");
    await ArtistModel.create({ id: "guest", name: "Guest" });
    await play(user, "t1", "main", "2026-02-01T10:00:00Z", 2, {
      artistIds: ["main", "guest"],
    });
    const r = range(2026);
    const cards = await artistCards(user, r.start, r.end, ["guest", "none"], 0);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: "guest", songs: 1, ms: 360_000 });
  });

  it("share is ms / totalMs, 0 without total", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z", 2);
    const r = range(2026);
    const [c] = await artistCards(user, r.start, r.end, ["a1"], 1_440_000);
    expect(c!.share).toBeCloseTo(0.25);
    const [z] = await artistCards(user, r.start, r.end, ["a1"], 0);
    expect(z!.share).toBe(0);
  });

  it("aggregates days, songs, first play and keeps input order", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a1");
    await song("t3", "a2");
    await play(user, "t1", "a1", "2026-03-01T10:00:00Z");
    await play(user, "t2", "a1", "2026-02-01T10:00:00Z");
    await play(user, "t2", "a1", "2026-02-01T12:00:00Z");
    await play(user, "t3", "a2", "2026-02-05T10:00:00Z");
    const r = range(2026);
    const cards = await artistCards(user, r.start, r.end, ["a2", "a1"], 1);
    expect(cards.map((c) => c.id)).toEqual(["a2", "a1"]);
    expect(cards[1]).toMatchObject({ days: 2, songs: 2 });
    expect(cards[1]!.firstPlayedAt).toEqual(new Date("2026-02-01T10:00:00Z"));
    expect(cards[1]!.firstPlayedLocal).toBe("2026-02-01");
  });

  it("firstPlayedLocal is the date in the user's timezone", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await play(user, "t1", "a1", "2025-12-31T23:30:00Z");
    await play(user, "t1", "a1", "2026-03-01T10:00:00Z");
    const r = range(2026);
    const [c] = await artistCards(user, r.start, r.end, ["a1"], 1);
    expect(c!.firstPlayedLocal).toBe("2026-01-01");
  });

  it("topSong is the artist's most-played track", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await song("t2", "a1");
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z", 1);
    await play(user, "t2", "a1", "2026-02-02T10:00:00Z", 3);
    const r = range(2026);
    const [c] = await artistCards(user, r.start, r.end, ["a1"], 1);
    expect(c!.topSong!.name).toBe("Song t2");
  });

  it("topSong image comes from the album, not the artist", async () => {
    const user = await berlinUser();
    await song("t1", "a1");
    await ArtistModel.updateOne({ id: "a1" }, { images: [] });
    await play(user, "t1", "a1", "2026-02-01T10:00:00Z");
    const r = range(2026);
    const [c] = await artistCards(user, r.start, r.end, ["a1"], 1);
    expect(c!.topSong).toEqual({ name: "Song t1", imageUrl: "mid-t1" });
  });
});
