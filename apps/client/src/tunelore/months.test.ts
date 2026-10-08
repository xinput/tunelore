import { describe, expect, it } from "vitest";

import { groupByMonth, monthKey } from "./months";

describe("monthKey", () => {
  it.each([
    ["2026-10-08", "2026-10"],
    ["2026-10", "2026-10"],
    ["2026-10-08T20:00", "2026-10"],
    ["2026-10-08T20:00:00", "2026-10"],
    ["2026", "2026"],
    ["soon", "soon"],
  ])("keys %s as %s", (value, expected) => {
    expect(monthKey(value)).toBe(expected);
  });

  it("uses local time for absolute timestamps", () => {
    const d = new Date(2026, 9, 31, 23, 30);
    expect(monthKey(d.toISOString())).toBe("2026-10");
  });
});

describe("groupByMonth", () => {
  const item = (id: string, date: string) => ({ id, date });

  it("groups consecutive items and keeps their order", () => {
    const groups = groupByMonth(
      [
        item("a", "2026-10-08"),
        item("b", "2026-10-01"),
        item("c", "2026-09-30"),
        item("d", "2026"),
      ],
      (i) => i.date,
    );
    expect(
      groups.map((g) => [g.key, g.label, g.items.map((i) => i.id)]),
    ).toEqual([
      ["2026-10", "October 2026", ["a", "b"]],
      ["2026-09", "September 2026", ["c"]],
      ["2026", "2026", ["d"]],
    ]);
  });

  it("returns no groups for no items", () => {
    expect(groupByMonth([], () => "")).toEqual([]);
  });
});
