import { describe, expect, it } from "vitest";

import { dateTile, initials, timeOf } from "./listing";

describe("dateTile", () => {
  it("splits a local date into weekday, day and month", () => {
    expect(dateTile("2026-11-06", "en-US")).toEqual({
      weekday: "FRI",
      day: "06",
      month: "NOV",
    });
  });

  it("reads a local date-time the same way", () => {
    expect(dateTile("2026-11-06T19:30:00", "en-US")).toEqual({
      weekday: "FRI",
      day: "06",
      month: "NOV",
    });
  });

  it("reads an absolute date-time in local time", () => {
    expect(dateTile("2026-11-06T12:00:00Z", "en-US").day).toBe("06");
  });

  it("drops the dots German abbreviations carry", () => {
    expect(dateTile("2026-11-06", "de-DE")).toEqual({
      weekday: "FR",
      day: "06",
      month: "NOV",
    });
  });
});

describe("timeOf", () => {
  it("gives the clock time of a local date-time", () => {
    expect(timeOf("2026-11-06T19:30:00")).toBe("19:30");
  });

  it("is null for a plain date", () => {
    expect(timeOf("2026-11-06")).toBeNull();
  });
});

describe("initials", () => {
  it("takes the first letters of the first two words", () => {
    expect(initials("Bad Omens")).toBe("BO");
    expect(initials("Stick to Your Guns")).toBe("ST");
  });

  it("skips a leading The", () => {
    expect(initials("The Narrator")).toBe("N");
  });
});
