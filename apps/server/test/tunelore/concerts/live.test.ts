import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { ArtistModel, TrackModel } from "../../../src/database/Models";
import {
  linkLineup,
  linkStats,
  liveForArtist,
  liveForSong,
  nameKey,
  songKey,
} from "../../../src/tunelore/concerts/live";
import type {
  ConcertEvent,
  ConcertStatus,
  ParsedSetlist,
} from "../../../src/tunelore/concerts/types";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

function setlist(
  sets: { encore?: number; songs: (string | [string, "tape"])[] }[],
): ParsedSetlist {
  return {
    setlist_id: "s",
    url: "",
    tour: "",
    date: "2024-01-01",
    venue_id: "v",
    venue_name: "",
    last_updated: "",
    sets: sets.map((s) => ({
      name: "",
      encore: s.encore ?? 0,
      songs: s.songs.map((x) => ({
        name: typeof x === "string" ? x : x[0],
        cover: null,
        with: null,
        tape: typeof x !== "string",
        info: "",
      })),
    })),
  };
}

async function concert(
  user: Types.ObjectId,
  key: string,
  o: Partial<ConcertEvent>,
  status: ConcertStatus = "completed",
  score: number | null = null,
) {
  await ConcertEventModel.create(eventDoc(key, o));
  await ConcertModel.create({
    userId: user,
    eventKey: key,
    status,
    score,
    startDate: new Date(`${o.date ?? "2024-01-01"}T19:00:00Z`),
  });
}

describe("nameKey and songKey", () => {
  it("ignore case, accents and punctuation", () => {
    expect(nameKey("Beyoncé")).toBe(nameKey("BEYONCE"));
    expect(nameKey("AC/DC")).toBe(nameKey("ac dc"));
  });

  it("drop Spotify's version suffixes from song names", () => {
    expect(songKey("Doomsday - Remastered 2021")).toBe(songKey("Doomsday"));
    expect(songKey("Doomsday (feat. Someone)")).toBe(songKey("doomsday"));
  });

  it("tell names without Latin letters apart", () => {
    expect(nameKey("Кино")).toBe(nameKey("КИНО"));
    expect(nameKey("Кино")).not.toBe(nameKey("Алиса"));
    expect(nameKey("ガガガSP")).not.toBe(nameKey("SP"));
    expect(nameKey("!!!")).toBe("!!!");
    expect(nameKey("!!!")).not.toBe(nameKey("+/-"));
    expect(songKey("紅")).not.toBe(songKey("桜"));
    expect(songKey("(Untitled)")).toBe("untitled");
  });
});

describe("probable setlists", () => {
  it("count the concert but no songs heard or song slots", async () => {
    const u = new Types.ObjectId();
    await concert(u, "manual:ca-x", {
      artists: [{ name: "Asking Alexandria", mbid: "", headliner: true }],
      setlists: {
        "Asking Alexandria": {
          ...setlist([{ songs: ["A Prophecy", "Alerion"] }]),
          probable: true,
        },
      },
    });
    const artist = await liveForArtist(u, "Asking Alexandria");
    expect(artist.count).toBe(1);
    expect(artist.songsHeard).toBe(0);
    const song = await liveForSong(u, "Alerion", ["Asking Alexandria"]);
    expect(song.count).toBe(0);
  });
});

describe("liveForArtist", () => {
  it("lists the completed concerts with the act, newest first, and counts songs heard", async () => {
    const u = new Types.ObjectId();
    await concert(
      u,
      "setlistfm:a",
      {
        title: "Architects @ Palladium",
        date: "2023-05-01",
        setlists: {
          Architects: setlist([{ songs: ["Doomsday", ["Intro", "tape"]] }]),
        },
      },
      "completed",
      8,
    );
    await concert(u, "eventim:b", {
      title: "Architects – Tour",
      date: "2024-06-01",
      artists: [{ name: "ARCHITECTS", mbid: "", headliner: true }],
    });
    await concert(
      u,
      "eventim:c",
      { artists: [{ name: "Architects", mbid: "", headliner: true }] },
      "planning",
    );
    await concert(u, "eventim:d", {
      artists: [{ name: "Other Band", mbid: "", headliner: true }],
    });

    const live = await liveForArtist(u, "Architects");
    expect(live.count).toBe(2);
    expect(live.songsHeard).toBe(1);
    expect(live.concerts.map((c) => [c.key, c.score])).toEqual([
      ["eventim:b", null],
      ["setlistfm:a", 8],
    ]);
  });
});

describe("liveForSong", () => {
  it("finds the concerts where the act played the song, with its place in the show", async () => {
    const u = new Types.ObjectId();
    await concert(u, "setlistfm:a", {
      date: "2023-05-01",
      setlists: {
        Architects: setlist([{ songs: ["Doomsday", "Animals", "Hereafter"] }]),
      },
    });
    await concert(u, "setlistfm:b", {
      date: "2024-05-01",
      setlists: {
        Architects: setlist([
          { songs: ["Animals", "Hereafter"] },
          { encore: 1, songs: ["Doomsday"] },
        ]),
      },
    });
    await concert(u, "setlistfm:c", {
      date: "2025-05-01",
      setlists: {
        Architects: setlist([{ songs: ["Animals", "Doomsday", "Hereafter"] }]),
        "Other Band": setlist([{ songs: ["Doomsday"] }]),
      },
    });

    const live = await liveForSong(u, "Doomsday - Remastered", ["Architects"]);
    expect(live.count).toBe(3);
    expect(live.concerts.map((c) => [c.key, c.slot])).toEqual([
      ["setlistfm:c", "Song 2 of 3"],
      ["setlistfm:b", "Encore"],
      ["setlistfm:a", "Opener"],
    ]);
  });
});

describe("linkStats", () => {
  it("adds Spotify ids to artists and songs found in the library, by name", async () => {
    await ArtistModel.create({ id: "art1", name: "Architects" });
    await TrackModel.create({
      id: "trk1",
      name: "Doomsday",
      artists: ["art1"],
    });
    await TrackModel.create({
      id: "trk2",
      name: "Doomsday",
      artists: ["other"],
    });

    const linked = await linkStats({
      topArtists: [
        { name: "architects", count: 3 },
        { name: "Local Band", count: 1 },
      ],
      topSongs: [
        { song: "doomsday", artist: "Architects", count: 2 },
        { song: "Unknown", artist: "Architects", count: 1 },
      ],
    });
    expect(linked.topArtists).toEqual([
      { name: "architects", count: 3, artistId: "art1" },
      { name: "Local Band", count: 1, artistId: null },
    ]);
    expect(linked.topSongs).toEqual([
      {
        song: "doomsday",
        artist: "Architects",
        count: 2,
        artistId: "art1",
        trackId: "trk1",
      },
      {
        song: "Unknown",
        artist: "Architects",
        count: 1,
        artistId: "art1",
        trackId: null,
      },
    ]);
  });
});

describe("linkLineup", () => {
  it("adds the Spotify id and images of each act found in the library, by name", async () => {
    await ArtistModel.create({
      id: "art1",
      name: "ERRA",
      images: [{ url: "erra.jpg", width: 160, height: 160 }],
    });
    await ArtistModel.create({ id: "art2", name: "Currents", images: [] });

    expect(await linkLineup(["Erra", "Currents", "Local Band"])).toEqual([
      {
        name: "Erra",
        artistId: "art1",
        images: [{ url: "erra.jpg", width: 160, height: 160 }],
      },
      { name: "Currents", artistId: "art2", images: [] },
      { name: "Local Band", artistId: null, images: [] },
    ]);
  });
});
