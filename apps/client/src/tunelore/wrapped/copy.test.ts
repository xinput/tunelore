import { describe, expect, it } from "vitest";

import {
  albumFactText,
  firstSongWhen,
  shortDate,
  musicalAgeAnswer,
  songFactText,
  VIBES,
  yearFactText,
  countdownText,
} from "./copy";

describe("musicalAgeAnswer", () => {
  it("compares with the previous year", () => {
    expect(musicalAgeAnswer(20, 19)).toBe("older");
    expect(musicalAgeAnswer(18, 19)).toBe("younger");
    expect(musicalAgeAnswer(19, 19)).toBe("same");
    expect(musicalAgeAnswer(19, null)).toBe("same");
  });
});

describe("songFactText", () => {
  it.each([
    [{ kind: "streak", days: 7 }, "You played it 7 days in a row"],
    [
      { kind: "oneDay", plays: 12, date: "2026-03-14" },
      "You played it 12 times on 14 March",
    ],
    [{ kind: "firstMonth", month: 3 }, "It joined your rotation in March"],
    [{ kind: "total", plays: 1234 }, "You played it 1,234 times this year"],
    [{ kind: "total", plays: 1 }, "You played it once this year"],
  ] as const)("%j", (fact, text) => {
    expect(songFactText(fact)).toBe(text);
  });
});

describe("albumFactText", () => {
  it("covers both kinds", () => {
    expect(albumFactText({ kind: "days", days: 41 })).toBe(
      "You came back to it on 41 different days",
    );
    expect(albumFactText({ kind: "minutes", ms: 60000 * 1234 })).toBe(
      "That is 1,234 minutes with this one album",
    );
  });
});

describe("yearFactText", () => {
  it.each([
    [
      { kind: "found", artistName: "Muse", playsSince: 1500 },
      "You found Muse, and have played them 1,500 times since",
    ],
    [
      { kind: "peakYear", artistName: "Muse", ms: 60000 * 3000 },
      "Muse had their biggest year ever: 3,000 minutes",
    ],
    [
      { kind: "loop", songName: "Hysteria", artistName: "Muse", ms: 6e7 },
      "Hysteria by Muse ran on loop for 1,000 minutes",
    ],
    [
      {
        kind: "album",
        albumName: "Absolution",
        artistName: "Muse",
        plays: 120,
      },
      "Absolution by Muse got 120 plays",
    ],
    [
      { kind: "stillPlaying", songName: "Hysteria", playsNow: 8 },
      "Hysteria still comes back: 8 times in 2026",
    ],
    [
      { kind: "faded", artistName: "Muse", msNow: 60000 * 20 },
      "Muse faded out: just 20 minutes in 2026",
    ],
    [
      { kind: "faded", artistName: "Muse", msNow: 0 },
      "Muse did not come up once in 2026",
    ],
    [{ kind: "minutes" }, "Music kept you company all year"],
  ] as const)("%j", (fact, text) => {
    expect(yearFactText(fact, 2026)).toBe(text);
  });
});

describe("VIBES", () => {
  it("has a title and one line for each of the ten vibes", () => {
    expect(Object.keys(VIBES)).toHaveLength(10);
    expect(VIBES.nightDrive.title).toBe("Night drive on an empty highway");
    for (const v of Object.values(VIBES)) {
      expect(v.line.length).toBeGreaterThan(10);
    }
  });
});

describe("firstSongWhen", () => {
  it("formats the local wall time without conversion", () => {
    expect(firstSongWhen("2026-01-01 00:30")).toBe("1 January · 00:30");
    expect(firstSongWhen("2025-03-12 23:05")).toBe("12 March · 23:05");
  });
});

describe("shortDate", () => {
  it("formats a local date without conversion", () => {
    expect(shortDate("2026-01-03")).toBe("3 Jan");
    expect(shortDate("2025-12-31")).toBe("31 Dec");
  });
});

describe("countdownText", () => {
  it.each([
    [0, ""],
    [1, " Counting down from one."],
    [2, " Counting down from two."],
    [3, " Counting down from three."],
  ])("%j song facts", (n, text) => {
    expect(countdownText(n)).toBe(text);
  });
});
