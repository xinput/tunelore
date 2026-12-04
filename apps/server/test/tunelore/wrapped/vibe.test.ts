import { describe, expect, it } from "vitest";

import { pickVibe } from "../../../src/tunelore/wrapped/vibe";

const g = (...top: [string, number][]) => ({
  distinct: top.length,
  top: top.map(([name, share]) => ({ name, share })),
});
const base = { lateShare: 0, averageYear: 2015, peakHour: 10 };

describe("pickVibe", () => {
  it("returns null without genres", () => {
    expect(pickVibe({ ...base, genres: null })).toBeNull();
  });

  it("heavy and late is basementShow", () => {
    expect(
      pickVibe({ ...base, genres: g(["Death Metal", 0.5]), lateShare: 0.3 }),
    ).toBe("basementShow");
  });

  it("heavy is arenaSoundcheck", () => {
    expect(
      pickVibe({ ...base, genres: g(["metalcore", 0.5]), lateShare: 0.29 }),
    ).toBe("arenaSoundcheck");
  });

  it("electronic and late is nightDrive", () => {
    expect(
      pickVibe({ ...base, genres: g(["Techno", 0.5]), lateShare: 0.4 }),
    ).toBe("nightDrive");
  });

  it("electronic is festivalMainStage", () => {
    expect(pickVibe({ ...base, genres: g(["big room", 0.5]) })).toBe(
      "festivalMainStage",
    );
  });

  it("game is arcadeAfterClosing", () => {
    expect(pickVibe({ ...base, genres: g(["video game music", 0.5]) })).toBe(
      "arcadeAfterClosing",
    );
  });

  it("acoustic is campfire", () => {
    expect(pickVibe({ ...base, genres: g(["indie folk", 0.5]) })).toBe(
      "campfire",
    );
  });

  it("chill is studyDesk", () => {
    expect(pickVibe({ ...base, genres: g(["Lo-Fi beats", 0.5]) })).toBe(
      "studyDesk",
    );
  });

  it("an old average year is vinylCafe", () => {
    expect(
      pickVibe({ ...base, genres: g(["rock", 0.5]), averageYear: 1990 }),
    ).toBe("vinylCafe");
  });

  it("pop at 17 to 21 is rooftopGoldenHour", () => {
    expect(
      pickVibe({ ...base, genres: g(["dance pop", 0.5]), peakHour: 19 }),
    ).toBe("rooftopGoldenHour");
  });

  it("anything else is garageRehearsal", () => {
    expect(pickVibe({ ...base, genres: g(["rock", 0.5]) })).toBe(
      "garageRehearsal",
    );
    expect(pickVibe({ ...base, genres: g(["pop", 0.5]), peakHour: 22 })).toBe(
      "garageRehearsal",
    );
  });

  it("uses the family with the highest score", () => {
    expect(
      pickVibe({
        ...base,
        genres: g(["pop", 0.3], ["folk", 0.2], ["acoustic", 0.2]),
      }),
    ).toBe("campfire");
  });
});
