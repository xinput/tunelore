import { describe, expect, it } from "vitest";

import { shortDuration } from "./format";

const min = 60_000;

describe("shortDuration", () => {
  it("shows minutes under an hour", () => {
    expect(shortDuration(42 * min + 30_000)).toBe("42 min");
  });

  it("shows whole hours from an hour on, so it fits a phone row", () => {
    expect(shortDuration(9 * 60 * min + 22 * min + 20_000)).toBe("9 h");
    expect(shortDuration(31 * 60 * min + 40 * min)).toBe("31 h");
  });
});
