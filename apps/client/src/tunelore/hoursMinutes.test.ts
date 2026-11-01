import { describe, expect, it } from "vitest";

import { hoursMinutes } from "./hoursMinutes";

const min = 60_000;

describe("hoursMinutes", () => {
  it("shows hours and minutes", () => {
    expect(hoursMinutes(5 * 60 * min + 45 * min + 10_000)).toBe("5 h 45 min");
    expect(hoursMinutes(42 * min)).toBe("42 min");
    expect(hoursMinutes(2 * 60 * min)).toBe("2 h");
  });
});
