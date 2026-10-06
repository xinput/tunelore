import { describe, expect, it } from "vitest";

import { recommendedRows } from "./recommended";

const list = Array.from({ length: 12 }, (_, i) => ({
  artistId: `a${i}`,
  artistName: `Artist ${i}`,
}));

describe("recommendedRows", () => {
  it("drops ignored artists and caps at 10 rows", () => {
    const { rows, hiddenCount } = recommendedRows(list, new Set(["a1"]), false);
    expect(rows).toHaveLength(10);
    expect(rows[0]!.artistId).toBe("a0");
    expect(rows[1]!.artistId).toBe("a2");
    expect(hiddenCount).toBe(1);
  });

  it("shows every row with showAll", () => {
    const { rows, hiddenCount } = recommendedRows(list, new Set(["a1"]), true);
    expect(rows).toHaveLength(11);
    expect(hiddenCount).toBe(0);
  });

  it("handles an empty list", () => {
    expect(recommendedRows([], new Set(), false)).toEqual({
      rows: [],
      hiddenCount: 0,
    });
  });
});
