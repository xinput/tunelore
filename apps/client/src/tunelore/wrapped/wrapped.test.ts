import { describe, expect, it } from "vitest";

import type { WrappedData } from "../types";
import {
  changeVsPrevious,
  changeLabel,
  closeTarget,
  durationText,
  minutes,
  parseYearParam,
  peakLabel,
  rangeLabel,
  shareFileName,
  slideList,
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

describe("slideList", () => {
  it("shows all 9 slides with era and concert data", () => {
    expect(slideList(data())).toEqual([
      "intro",
      "minutes",
      "topArtist",
      "topSongs",
      "clock",
      "discovery",
      "live",
      "era",
      "summary",
    ]);
  });

  it("drops the era slide without era data", () => {
    const ids = slideList(data({ era: null }));
    expect(ids).toHaveLength(8);
    expect(ids).not.toContain("era");
  });

  it("drops the live slide without concerts", () => {
    const ids = slideList(data({ concerts: null }));
    expect(ids).toHaveLength(8);
    expect(ids).not.toContain("live");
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
    expect(shareFileName(2026, 3, "topArtist")).toBe(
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
    ).toBe("Spotify refused the change. Try Settings → Account → Relog.");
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
