import { describe, expect, it } from "vitest";

import { dateTile, playsLine, timeOf } from "./listing";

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

describe("playsLine", () => {
  it("says how often the user played the act", () => {
    expect(playsLine(48, false)).toBe("You played them 48×");
  });

  it("speaks of the lineup for festivals", () => {
    expect(playsLine(48, true)).toBe("48 plays from this lineup");
  });

  it("is null without plays", () => {
    expect(playsLine(0, false)).toBeNull();
  });
});
