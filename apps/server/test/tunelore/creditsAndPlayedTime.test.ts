import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import {
  AlbumModel,
  ArtistModel,
  InfosModel,
  TrackModel,
} from "../../src/database/Models";
import {
  getMostListenedSongOfArtist,
  getTotalListeningOfArtist,
} from "../../src/database/queries/artist";
import {
  getBest,
  getRankOf,
  getTimePer,
  ItemType,
} from "../../src/database/queries/stats";
import type { User } from "../../src/database/schemas/user";
import { Timesplit } from "../../src/tools/types";
import { storePlays } from "../../src/tunelore/pendingPlays";
import {
  discovery,
  topArtists,
  totals,
} from "../../src/tunelore/wrapped/queries";
import { makeUser, playTrack, useMemoryMongo } from "./helpers";

useMemoryMongo();

const START = new Date("2026-01-01T00:00:00Z");
const END = new Date("2027-01-01T00:00:00Z");
const day = (d: number) => new Date(Date.UTC(2026, 4, d, 12));

function user(): Promise<User> {
  return makeUser({
    settings: {
      timezone: "UTC",
      dateFormat: "default",
      metricUsed: "number",
      nbElements: 10,
    } as User["settings"],
  });
}

/**
 * "main feat. guest": 2 plays; "main" solo: 1; "guest" solo: 1. Both have 3
 * plays; main's are all primary credits, so main ranks first.
 */
async function featuredHistory(u: User) {
  const owner = u._id as Types.ObjectId;
  for (const id of ["main", "guest"]) {
    await ArtistModel.create({ id, name: id });
  }
  await AlbumModel.create({ id: "al", name: "al", artists: ["main"] });
  await TrackModel.create({
    id: "feat",
    name: "feat",
    album: "al",
    artists: ["main", "guest"],
    duration_ms: 180_000,
  });
  for (const id of ["solo", "guestSolo"]) {
    await TrackModel.create({
      id,
      name: id,
      album: "al",
      artists: [id === "solo" ? "main" : "guest"],
      duration_ms: 180_000,
    });
  }
  const extra = { albumId: "al", msPlayed: 60_000 };
  await playTrack(owner, "feat", "main", [day(1), day(2)], {
    ...extra,
    artistIds: ["main", "guest"],
  });
  await playTrack(owner, "solo", "main", [day(3)], extra);
  await playTrack(owner, "guestSolo", "guest", [day(4)], {
    ...extra,
    artistIds: ["guest"],
  });
}

describe("featured artists", () => {
  it("get the play in Wrapped's top artists, ranked lower, and discovery", async () => {
    const u = await user();
    await featuredHistory(u);
    const top = await topArtists(u, START, END, 5);
    expect(top.map((a) => [a.id, a.plays])).toEqual([
      ["main", 3],
      ["guest", 3],
    ]);
    const d = await discovery(u, START, END, true);
    expect(d.distinctArtists).toBe(2);
    expect(d.newArtists).toBe(2);
  });

  it("rank lower on the top artists page, totals count each play once", async () => {
    const u = await user();
    await featuredHistory(u);
    const best = await getBest(ItemType.artist, u, START, END, 10, 0);
    expect(best.map((b) => [b._id, b.count])).toEqual([
      ["main", 3],
      ["guest", 3],
    ]);
    expect(best[0].total_count).toBe(4);
    expect(best[0].total_duration_ms).toBe(4 * 60_000);
    expect((await getRankOf(ItemType.artist, u, "main")).index).toBe(0);
    expect((await getRankOf(ItemType.artist, u, "guest")).index).toBe(1);
  });

  it("get the play on their artist page", async () => {
    const u = await user();
    await featuredHistory(u);
    const total = await getTotalListeningOfArtist(u, "guest");
    expect(total.count).toBe(3);
    expect(total.differents).toBe(2);
    const songs = await getMostListenedSongOfArtist(u, "guest", 5);
    expect(songs.map((s: { _id: string }) => s._id).sort()).toEqual([
      "feat",
      "guestSolo",
    ]);
  });
});

describe("played time", () => {
  it("is what stats and Wrapped sum, not the track length", async () => {
    const u = await user();
    await featuredHistory(u);
    const t = await totals(u, START, END);
    expect(t.ms).toBe(4 * 60_000);
    const per = await getTimePer(u, START, END, Timesplit.all);
    expect(per[0].count).toBe(4 * 60_000);
  });

  it("falls back to the track length for a play not estimated yet", async () => {
    const u = await user();
    await playTrack(u._id as Types.ObjectId, "t", "a", [day(1)]);
    expect((await totals(u, START, END)).ms).toBe(180_000);
  });
});

describe("storePlays played time", () => {
  async function known() {
    await TrackModel.create({
      id: "t1",
      name: "t1",
      album: "al",
      artists: ["a"],
      duration_ms: 200_000,
    });
  }
  const imported = (at: Date, msPlayed: number) => ({
    trackId: "t1",
    playedAt: at,
    trackName: "t1",
    artistName: "a",
    msPlayed,
  });

  it("stores the export's ms_played as exact", async () => {
    const u = await user();
    await known();
    await storePlays(u._id.toString(), [imported(day(1), 45_000)]);
    const p = await InfosModel.findOne({ owner: u._id }).lean();
    expect(p?.msPlayed).toBe(45_000);
    expect(p?.msPlayedExact).toBe(true);
  });

  it("makes an already stored polled play exact", async () => {
    const u = await user();
    await known();
    await playTrack(u._id as Types.ObjectId, "t1", "a", [day(1)], {
      msPlayed: 200_000,
    });
    const r = await storePlays(u._id.toString(), [
      imported(new Date(day(1).getTime() + 5_000), 41_000),
    ]);
    expect(r.duplicates).toBe(1);
    const plays = await InfosModel.find({ owner: u._id }).lean();
    expect(plays).toHaveLength(1);
    expect(plays[0]?.msPlayed).toBe(41_000);
    expect(plays[0]?.msPlayedExact).toBe(true);
  });

  it("re-estimates the polled play after a newly imported one", async () => {
    const u = await user();
    await known();
    const later = new Date(day(1).getTime() + 50_000);
    await playTrack(u._id as Types.ObjectId, "t1", "a", [later], {
      id: "other",
      msPlayed: 180_000,
    });
    await storePlays(u._id.toString(), [imported(day(1), 45_000)]);
    const polled = await InfosModel.findOne({ owner: u._id, id: "other" });
    expect(polled?.msPlayed).toBe(50_000);
  });
});
