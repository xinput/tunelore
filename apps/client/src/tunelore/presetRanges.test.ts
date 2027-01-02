import { describe, expect, it } from "vitest";

import {
  presetLabel,
  presetsAreOld,
  presetShortLabel,
  presetStart,
} from "./presetRanges";

const now = new Date(2026, 10, 1, 9, 0); // Sunday 1 November

describe("presetStart", () => {
  it("starts Today at midnight", () => {
    expect(presetStart("Today", now)).toEqual(new Date(2026, 10, 1));
  });

  it("makes week and month the last 7 and 30 days, so they are never empty on a Sunday or the 1st", () => {
    expect(presetStart("This week", now)).toEqual(new Date(2026, 9, 25, 9, 0));
    expect(presetStart("This month", now)).toEqual(new Date(2026, 9, 2, 9, 0));
  });

  it("starts the year on 1 January", () => {
    expect(presetStart("This year", now)).toEqual(new Date(2026, 0, 1));
  });
});

describe("presetsAreOld", () => {
  it("is true on another day or after an hour", () => {
    const at = (h: number, mi = 0) => new Date(2026, 10, 1, h, mi);
    expect(presetsAreOld(at(9), at(9, 59))).toBe(false);
    expect(presetsAreOld(at(9), at(10, 1))).toBe(true);
    expect(presetsAreOld(at(23, 50), at(24, 5))).toBe(true);
  });
});

describe("preset labels", () => {
  it("names the rolling periods for what they are", () => {
    expect(presetLabel("This week")).toBe("Last 7 days");
    expect(presetLabel("This month")).toBe("Last 30 days");
    expect(presetLabel("This year")).toBe("This year");
    expect(presetLabel("All")).toBe("All time");
  });

  it("has short labels for narrow screens", () => {
    expect(presetShortLabel("This week")).toBe("7 days");
    expect(presetShortLabel("This month")).toBe("30 days");
    expect(presetShortLabel("This year")).toBe("Year");
    expect(presetShortLabel("Today")).toBe("Today");
  });
});
