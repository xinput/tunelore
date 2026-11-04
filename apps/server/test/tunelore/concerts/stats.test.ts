import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { concertStats } from "../../../src/tunelore/concerts/stats";
import type {
  ConcertEvent,
  ConcertStatus,
  ParsedSetlist,
} from "../../../src/tunelore/concerts/types";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

function setlist(songs: { name: string; tape?: boolean }[]): ParsedSetlist {
  return {
    setlist_id: "s",
    url: "",
    tour: "",
    date: "2024-01-01",
    venue_id: "v",
    venue_name: "",
    last_updated: "",
    sets: [
      {
        name: "",
        encore: 0,
        songs: songs.map((s) => ({
          name: s.name,
          cover: null,
          with: null,
          tape: !!s.tape,
          info: "",
        })),
      },
    ],
  };
}

async function concert(
  user: Types.ObjectId,
  key: string,
  o: Partial<ConcertEvent>,
  status: ConcertStatus = "completed",
  startDate = new Date(`${o.date ?? "2024-01-01"}T19:00:00Z`),
) {
  if (!(await ConcertEventModel.exists({ key }))) {
    await ConcertEventModel.create(eventDoc(key, o));
  }
  await ConcertModel.create({ userId: user, eventKey: key, status, startDate });
}

describe("concertStats", () => {
  it("is null without completed concerts", async () => {
    const u = new Types.ObjectId();
    await concert(u, "eventim:p", {}, "planning");
    expect(await concertStats(u)).toBeNull();
  });

  it("counts per year, acts, cities and songs", async () => {
    const u = new Types.ObjectId();
    await concert(u, "setlistfm:a", {
      date: "2023-05-01",
      city: "Köln",
      venueName: "Palladium",
      setlists: {
        Architects: setlist([
          { name: "Doomsday" },
          { name: "Intro", tape: true },
        ]),
        "Architects · 2023-05-02": setlist([{ name: "Doomsday" }]),
      },
    });
    await concert(u, "eventim:b", {
      date: "2024-06-01",
      city: "Cologne",
      venueName: "E-Werk",
      artists: [{ name: "Architects", mbid: "", headliner: true }],
    });
    const s = (await concertStats(u))!;
    expect(s.count).toBe(2);
    expect(s.perYear).toEqual([
      { year: 2023, count: 1 },
      { year: 2024, count: 1 },
    ]);
    expect(s.topArtists).toEqual([{ name: "Architects", count: 2 }]);
    expect(s.topCities).toEqual([{ name: "Köln", count: 2 }]);
    expect(s.topSongs).toEqual([
      { song: "Doomsday", artist: "Architects", count: 2 },
    ]);
    expect(s.songsHeard).toBe(2);
  });

  it("counts the act of a probable setlist but not its songs", async () => {
    const u = new Types.ObjectId();
    await concert(u, "manual:ca-x", {
      artists: [{ name: "Asking Alexandria", mbid: "", headliner: true }],
      setlists: {
        "Asking Alexandria": {
          ...setlist([{ name: "A Prophecy" }]),
          probable: true,
        },
      },
    });
    const s = (await concertStats(u))!;
    expect(s.topArtists).toEqual([{ name: "Asking Alexandria", count: 1 }]);
    expect(s.topSongs).toEqual([]);
    expect(s.songsHeard).toBe(0);
  });

  it("merges venue spellings across providers", async () => {
    const u = new Types.ObjectId();
    await concert(u, "eventim:1", { venueName: "E-Werk Köln", city: "Köln" });
    await concert(u, "setlistfm:2", { venueName: "E-Werk", city: "Cologne" });
    expect((await concertStats(u))!.topVenues).toEqual([
      { name: "E-Werk", count: 2 },
    ]);
  });

  it("appends the city when two venues share a name", async () => {
    const u = new Types.ObjectId();
    await concert(u, "eventim:1", { venueName: "E-Werk", city: "Köln" });
    await concert(u, "eventim:2", { venueName: "E-Werk", city: "Erlangen" });
    expect(
      (await concertStats(u))!.topVenues.map((v) => v.name).sort(),
    ).toEqual(["E-Werk (Erlangen)", "E-Werk (Köln)"]);
  });

  it("ignores planning and dropped entries and other users", async () => {
    const u = new Types.ObjectId();
    await concert(u, "eventim:1", {});
    await concert(u, "eventim:2", {}, "planning");
    await concert(u, "eventim:3", {}, "dropped");
    await concert(new Types.ObjectId(), "eventim:4", {});
    expect((await concertStats(u))!.count).toBe(1);
  });
});
