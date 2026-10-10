import { describe, expect, it } from "vitest";

import {
  availableYears,
  startOfYearIn,
  yearOf,
  yearRange,
} from "../../../src/tunelore/wrapped/period";

const NOW = new Date("2026-10-10T12:00:00Z");

describe("startOfYearIn", () => {
  it("returns local midnight on 1 January as an instant", () => {
    expect(startOfYearIn(2026, "Europe/Berlin").toISOString()).toBe(
      "2025-12-31T23:00:00.000Z",
    );
    expect(startOfYearIn(2026, "UTC").toISOString()).toBe(
      "2026-01-01T00:00:00.000Z",
    );
    expect(startOfYearIn(2026, "America/New_York").toISOString()).toBe(
      "2026-01-01T05:00:00.000Z",
    );
  });
});

describe("yearOf", () => {
  it("reads the year in the given timezone", () => {
    const lateNewYearsEve = new Date("2025-12-31T23:30:00Z");
    expect(yearOf(lateNewYearsEve, "Europe/Berlin")).toBe(2026);
    expect(yearOf(lateNewYearsEve, "UTC")).toBe(2025);
  });
});

describe("yearRange", () => {
  it("ends the current year at now and marks it partial", () => {
    const r = yearRange(2026, "Europe/Berlin", NOW);
    expect(r.partial).toBe(true);
    expect(r.end).toEqual(NOW);
  });

  it("covers a past year up to the next local new year", () => {
    const r = yearRange(2025, "Europe/Berlin", NOW);
    expect(r.partial).toBe(false);
    expect(r.end.toISOString()).toBe("2025-12-31T23:00:00.000Z");
    // basicMatch uses $gt, so start sits 1 ms before local midnight.
    expect(r.start.toISOString()).toBe("2024-12-31T22:59:59.999Z");
  });
});

describe("availableYears", () => {
  it("lists every year from the first play to now, newest first", () => {
    expect(
      availableYears(new Date("2024-03-01T00:00:00Z"), "UTC", NOW),
    ).toEqual([2026, 2025, 2024]);
  });

  it("is empty without a first play", () => {
    expect(availableYears(undefined, "UTC", NOW)).toEqual([]);
  });
});
