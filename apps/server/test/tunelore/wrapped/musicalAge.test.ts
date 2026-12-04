import { describe, expect, it } from "vitest";

import {
  musicalAge,
  musicalAgeOf,
} from "../../../src/tunelore/wrapped/musicalAge";
import type { WrappedEra } from "../../../src/tunelore/wrapped/queries";

const era = (averageYear: number): WrappedEra => ({
  decades: [],
  averageYear,
  shareThisYear: 0,
});

describe("musicalAgeOf", () => {
  it("is year minus average year plus 16", () => {
    expect(musicalAgeOf(2026, 2022)).toBe(20);
    expect(musicalAgeOf(2025, 2022)).toBe(19);
  });

  it("clamps to 10-99", () => {
    expect(musicalAgeOf(2026, 2026)).toBe(16);
    expect(musicalAgeOf(2026, 1900)).toBe(99);
    expect(musicalAgeOf(2026, 2030)).toBe(12);
    expect(musicalAgeOf(2026, 2040)).toBe(10);
  });
});

describe("musicalAge", () => {
  it("is null without a current era", () => {
    expect(musicalAge(null, era(2020), 2026)).toBeNull();
    expect(musicalAge(null, null, 2026)).toBeNull();
  });

  it("has a null previousAge without a previous era", () => {
    expect(musicalAge(era(2020), null, 2026)).toEqual({
      age: 22,
      previousAge: null,
    });
  });

  it("reads unchanged taste as one year older", () => {
    const result = musicalAge(era(2015), era(2015), 2026);
    expect(result).toEqual({ age: 27, previousAge: 26 });
  });
});
