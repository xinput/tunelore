import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildForecast,
  forecast,
} from "../../../src/tunelore/concerts/forecast";
import {
  jsonResponse,
  knownTrack,
  playTrack,
  stubFetch,
  useMemoryMongo,
} from "../helpers";

useMemoryMongo();

const show = (...songs: string[]) => songs;
const filler = (n: number, tag: string) =>
  Array.from({ length: n }, (_, i) => `${tag} ${i}`);

describe("buildForecast", () => {
  const shows = [
    show("Opener", "Low Tide", "Northern Lights", ...filler(4, "a")),
    show("Opener", "Low Tide", "Northern Lights", ...filler(4, "b")),
    show("Opener", "Low Tide", "Paper Lanterns", ...filler(4, "c")),
    show("Opener", "Northern Lights", "Paper Lanterns", ...filler(4, "d")),
    show("Opener", "Low Tide", "Northern Lights", ...filler(4, "e")),
  ];

  it("ranks songs by how often they were played lately", () => {
    const f = buildForecast("Ghost Harbor", shows, new Map())!;
    expect(f.shows).toBe(5);
    expect(f.setLength).toBe(7);
    expect(f.top).toEqual([
      { name: "Opener", played: 5 },
      { name: "Low Tide", played: 4 },
      { name: "Northern Lights", played: 4 },
    ]);
    expect(f.headline).toEqual({ name: "Opener", played: 5 });
    expect(f.known).toBe(0);
  });

  it("headlines the regular the user played most and counts known songs", () => {
    const mine = new Map([
      ["northern lights", 212],
      ["low tide", 30],
      ["not played live", 1],
    ]);
    const f = buildForecast("Ghost Harbor", shows, mine)!;
    expect(f.headline).toEqual({ name: "Northern Lights", played: 4 });
    expect(f.known).toBe(2);
  });

  it("counts a song once per show, ignoring remaster suffixes", () => {
    const f = buildForecast(
      "X",
      shows.map((s) => [...s, "Low Tide - Remastered 2021"]),
      new Map(),
    )!;
    expect(f.top[1]).toEqual({ name: "Low Tide", played: 5 });
  });

  it("needs five shows", () => {
    expect(buildForecast("X", shows.slice(0, 4), new Map())).toBeNull();
  });
});

describe("forecast", () => {
  beforeEach(() => vi.stubEnv("SETLISTFM_API_KEY", "k"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reads the favourite act's recent setlists from setlist.fm", async () => {
    const owner = new Types.ObjectId();
    await knownTrack("t1", "Northern Lights", "a1", "Ghost Harbor");
    await playTrack(
      owner,
      "t1",
      "a1",
      [1, 2, 3, 4, 5].map((d) => new Date(Date.UTC(2026, 0, d))),
    );
    const recent = new Date(Date.now() - 30 * 86400000);
    const sfmDate = (d: Date) =>
      `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;
    const setlist = (i: number) => ({
      id: `s${i}`,
      eventDate: sfmDate(new Date(recent.getTime() - i * 86400000)),
      artist: { mbid: "mb-1", name: "Ghost Harbor" },
      venue: { id: "v", name: "Hall" },
      sets: {
        set: [
          {
            song: ["Northern Lights", ...filler(5, `x${i}`)].map((name) => ({
              name,
            })),
          },
        ],
      },
    });
    const fetch = stubFetch((url) => {
      expect(url.pathname).toMatch(/\/search\/setlists$/);
      expect(url.searchParams.get("artistMbid")).toBe("mb-1");
      return jsonResponse({
        setlist: [0, 1, 2, 3, 4, 5].map(setlist),
        total: 6,
        page: 1,
        itemsPerPage: 20,
      });
    });

    const f = await forecast(owner, {
      date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      artists: [{ name: "Ghost Harbor", mbid: "mb-1", headliner: false }],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(f).toMatchObject({
      artist: "Ghost Harbor",
      shows: 6,
      headline: { name: "Northern Lights", played: 6 },
      setLength: 6,
      known: 1,
    });
  });
});
