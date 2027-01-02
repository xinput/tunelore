import { describe, expect, it } from "vitest";

import type { TimeMachineYear, WrappedData } from "../types";
import {
  changeVsPrevious,
  changeLabel,
  closeTarget,
  defaultWrappedYear,
  durationText,
  isWrappedSeason,
  minutes,
  parseYearParam,
  peakLabel,
  rangeLabel,
  shareFileName,
  slideIndexBySlug,
  slideList,
  slideSlug,
  type SlideEntry,
  afterglowMultiple,
  wrappedErrorMessage,
} from "./wrapped";

const HOUR = 3600e3;

function data(o: Partial<WrappedData> = {}): WrappedData {
  return {
    year: 2026,
    partial: false,
    start: "2025-12-31T22:59:59.999Z",
    end: "2026-12-31T23:00:00.000Z",
    firstYear: false,
    totalMs: 0,
    totalPlays: 1,
    monthMs: Array(12).fill(0),
    previousYearMs: null,
    topArtists: [],
    topArtistPeakMonth: 1,
    topSongs: [],
    firstSong: null,
    musicalAge: null,
    genres: null,
    songFacts: [],
    distinctSongs: 0,
    distinctAlbums: 0,
    topAlbums: [],
    artistCards: [],
    vibe: null,
    hourMs: Array(24).fill(0),
    peakHour: 0,
    lateShare: 0,
    distinctArtists: 1,
    newArtists: null,
    bestNewFind: null,
    era: { decades: [], averageYear: 2014, shareThisYear: 0 },
    concerts: {
      shows: 2,
      acts: 3,
      songsHeard: 30,
      mostSeen: null,
      afterglow: null,
    },
    ...o,
  };
}

describe("peakLabel", () => {
  it.each([
    [4, "Night owl"],
    [5, "Early bird"],
    [10, "Early bird"],
    [11, "Daytime listener"],
    [16, "Daytime listener"],
    [17, "Evening listener"],
    [21, "Evening listener"],
    [22, "Night owl"],
    [0, "Night owl"],
  ])("hour %i is %s", (hour, label) => {
    expect(peakLabel(hour)).toBe(label);
  });
});

describe("durationText and minutes", () => {
  it("writes days and hours", () => {
    expect(durationText(5 * HOUR)).toBe("5 hours");
    expect(durationText(25 * HOUR)).toBe("1 day and 1 hour");
    expect(durationText(405 * HOUR)).toBe("16 days and 21 hours");
  });

  it("rounds minutes", () => {
    expect(minutes(90_000)).toBe(2);
  });
});

const tmYear = (year: number): TimeMachineYear => ({
  year,
  topArtist: { name: "A", imageUrl: null },
  topSong: null,
  ms: 1,
  fact: { kind: "minutes" },
});

const album = {
  id: "al",
  name: "Al",
  artistName: "A",
  imageUrl: null,
  plays: 1,
  ms: 1,
  days: 1,
  fact: null,
};

const full = (o: Partial<WrappedData> = {}) =>
  data({
    firstSong: {
      id: "s",
      name: "S",
      artistName: "A",
      imageUrl: null,
      playedAt: "2026-01-01T00:00:00.000Z",
      local: "2026-01-01 01:00",
    },
    musicalAge: { age: 20, previousAge: 19 },
    genres: { distinct: 3, top: [{ name: "rock", share: 1 }] },
    songFacts: [1, 2, 3].map((i) => ({
      id: `s${i}`,
      fact: { kind: "total" as const, plays: 9 },
    })),
    distinctSongs: 50,
    topAlbums: [album],
    artistCards: [
      {
        id: "a",
        firstPlayedAt: "2026-01-01T00:00:00.000Z",
        firstPlayedLocal: "2026-01-01",
        days: 1,
        songs: 1,
        ms: 1,
        share: 0.1,
        topSong: null,
      },
    ],
    vibe: "campfire",
    ...o,
  });

const ids = (l: SlideEntry[]) => l.map((e) => e.id);

describe("slideList", () => {
  it("lists every slide in story order", () => {
    expect(slideList(full(), [tmYear(2024), tmYear(2025)])).toEqual([
      { id: "intro" },
      { id: "firstSong" },
      { id: "minutes" },
      { id: "musicalAge" },
      { id: "genres" },
      { id: "songsCount" },
      { id: "songFact", n: 3 },
      { id: "songFact", n: 2 },
      { id: "songFact", n: 1 },
      { id: "topSongs" },
      { id: "albums" },
      { id: "topArtist" },
      { id: "artistCards" },
      { id: "discovery" },
      { id: "clock" },
      { id: "live" },
      { id: "era" },
      { id: "vibe" },
      { id: "timeMachineIntro" },
      { id: "timeMachineYear", n: 2025 },
      { id: "timeMachineYear", n: 2024 },
      { id: "summary" },
    ]);
  });

  it("keeps only the base slides for empty new data", () => {
    expect(ids(slideList(data(), []))).toEqual([
      "intro",
      "minutes",
      "topSongs",
      "topArtist",
      "discovery",
      "clock",
      "live",
      "era",
      "summary",
    ]);
  });

  it("drops the era slide without era data", () => {
    expect(ids(slideList(full({ era: null }), []))).not.toContain("era");
  });

  it("drops the live slide without concerts", () => {
    expect(ids(slideList(full({ concerts: null }), []))).not.toContain("live");
  });

  it("drops firstSong, musicalAge and songsCount without data", () => {
    const l = ids(
      slideList(
        full({ firstSong: null, musicalAge: null, distinctSongs: 0 }),
        [],
      ),
    );
    expect(l).not.toContain("firstSong");
    expect(l).not.toContain("musicalAge");
    expect(l).not.toContain("songsCount");
  });

  it("drops genres and vibe without genres", () => {
    const l = ids(slideList(full({ genres: null }), []));
    expect(l).not.toContain("genres");
    expect(l).not.toContain("vibe");
  });

  it("drops vibe alone without a vibe", () => {
    const l = ids(slideList(full({ vibe: null }), []));
    expect(l).toContain("genres");
    expect(l).not.toContain("vibe");
  });

  it("shows one song fact with rank 1 for a single fact", () => {
    const l = slideList(full({ songFacts: full().songFacts.slice(0, 1) }), []);
    expect(l.filter((e) => e.id === "songFact")).toEqual([
      { id: "songFact", n: 1 },
    ]);
  });

  it("drops albums and artist cards when empty", () => {
    const l = ids(slideList(full({ topAlbums: [], artistCards: [] }), []));
    expect(l).not.toContain("albums");
    expect(l).not.toContain("artistCards");
  });

  it("drops both time machine slides without years", () => {
    const l = ids(slideList(full(), []));
    expect(l).not.toContain("timeMachineIntro");
    expect(l).not.toContain("timeMachineYear");
  });
});

describe("slideSlug", () => {
  it("keeps old slugs and builds new ones", () => {
    expect(slideSlug({ id: "topArtist" })).toBe("top-artist");
    expect(slideSlug({ id: "vibe" })).toBe("music-spot");
    expect(slideSlug({ id: "songFact", n: 3 })).toBe("song-3");
    expect(slideSlug({ id: "timeMachineIntro" })).toBe("time-machine");
    expect(slideSlug({ id: "timeMachineYear", n: 2018 })).toBe(
      "time-machine-2018",
    );
  });

  it("is unique across a full list", () => {
    const slugs = slideList(full(), [tmYear(2024), tmYear(2025)]).map(
      slideSlug,
    );
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe("afterglowMultiple", () => {
  it("is the rounded factor, null from zero plays", () => {
    expect(afterglowMultiple(2, 8)).toBe("4×");
    expect(afterglowMultiple(3, 10)).toBe("3.3×");
    expect(afterglowMultiple(0, 8)).toBeNull();
  });
});

describe("changeVsPrevious", () => {
  it("is a rounded percentage, null without a previous year", () => {
    expect(changeVsPrevious(118, 100)).toBe(18);
    expect(changeVsPrevious(80, 100)).toBe(-20);
    expect(changeVsPrevious(100, null)).toBeNull();
  });
});

describe("rangeLabel", () => {
  it("labels a full year", () => {
    expect(rangeLabel(data())).toBe("1 Jan – 31 Dec");
  });

  it("labels the current year as so far", () => {
    expect(
      rangeLabel(data({ partial: true, end: "2026-10-10T12:00:00.000Z" })),
    ).toBe("1 Jan – 10 Oct, so far");
  });
});

describe("shareFileName", () => {
  it("names the PNG by year, position and slide", () => {
    expect(shareFileName(2026, 3, { id: "topArtist" })).toBe(
      "tunelore-wrapped-2026-3-top-artist.png",
    );
  });
});

describe("parseYearParam", () => {
  it("accepts past years and defaults to the current year", () => {
    expect(parseYearParam(undefined, 2026)).toBe(2026);
    expect(parseYearParam("2024", 2026)).toBe(2024);
  });

  it("rejects text and future years", () => {
    expect(parseYearParam("abc", 2026)).toBeNull();
    expect(parseYearParam("2099", 2026)).toBeNull();
    expect(parseYearParam("2024.5", 2026)).toBeNull();
  });
});

describe("defaultWrappedYear", () => {
  const years = { years: [2027, 2026, 2025], current: 2027 };

  it("opens the finished year in January", () => {
    expect(defaultWrappedYear(years, new Date(2027, 0, 2))).toBe(2026);
    expect(defaultWrappedYear(years, new Date(2027, 0, 31))).toBe(2026);
  });

  it("opens the current year from February on", () => {
    expect(defaultWrappedYear(years, new Date(2027, 1, 1))).toBe(2027);
  });

  it("stays on the current year when last year has no plays", () => {
    expect(
      defaultWrappedYear(
        { years: [2027], current: 2027 },
        new Date(2027, 0, 2),
      ),
    ).toBe(2027);
  });

  it("is used only without a year in the URL", () => {
    expect(parseYearParam(undefined, 2027, 2026)).toBe(2026);
    expect(parseYearParam("2027", 2027, 2026)).toBe(2027);
  });
});

describe("wrappedErrorMessage", () => {
  it("explains known failures", () => {
    expect(wrappedErrorMessage({ response: { status: 422 } })).toBe(
      "No plays recorded in this year",
    );
    expect(wrappedErrorMessage({ response: { status: 409 } })).toBe(
      "This playlist is already updating",
    );
    expect(
      wrappedErrorMessage({
        response: { status: 400, data: { spotifyStatus: 403 } },
      }),
    ).toBe(
      "Spotify refused the change. Try Settings → Account → Log in again.",
    );
    expect(wrappedErrorMessage(new Error("x"))).toBe(
      "Could not update the playlist",
    );
  });
});

describe("closeTarget", () => {
  it("goes back inside the app, else home", () => {
    expect(closeTarget("abc123")).toBe(-1);
    expect(closeTarget("default")).toBe("/");
  });
});

describe("changeLabel", () => {
  it("names the whole last year, or the same point of it while the year runs", () => {
    expect(changeLabel(18, 2025, false)).toBe("18% more than in 2025");
    expect(changeLabel(-20, 2025, true)).toBe(
      "20% less than by this time in 2025",
    );
  });
});

describe("slideIndexBySlug", () => {
  const entries = [
    { id: "intro" as const },
    { id: "songFact" as const, n: 2 },
    { id: "timeMachineYear" as const, n: 2024 },
  ];

  it("finds the entry with that slug", () => {
    expect(slideIndexBySlug(entries, "intro")).toBe(0);
    expect(slideIndexBySlug(entries, "song-2")).toBe(1);
    expect(slideIndexBySlug(entries, "time-machine-2024")).toBe(2);
  });

  it("returns -1 for a slug that is not in the list", () => {
    expect(slideIndexBySlug(entries, "time-machine-2019")).toBe(-1);
  });
});

describe("isWrappedSeason", () => {
  it("is off from January to mid November", () => {
    expect(isWrappedSeason(new Date(2027, 0, 2))).toBe(false);
    expect(isWrappedSeason(new Date(2027, 5, 15))).toBe(false);
    expect(isWrappedSeason(new Date(2027, 10, 19, 23, 59))).toBe(false);
  });

  it("is on from November 20 to December 31", () => {
    expect(isWrappedSeason(new Date(2027, 10, 20))).toBe(true);
    expect(isWrappedSeason(new Date(2027, 10, 30))).toBe(true);
    expect(isWrappedSeason(new Date(2027, 11, 31, 23, 59))).toBe(true);
  });
});
