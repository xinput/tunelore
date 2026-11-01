process.env.TZ = "UTC";

import { describe, expect, it } from "vitest";

import {
  resolveInterval,
  type AffinityInterval,
} from "../../../src/tunelore/affinity/interval";

const now = new Date("2026-10-09T15:30:00Z"); // Friday

describe("resolveInterval", () => {
  it.each([
    ["Today", "2026-10-09T00:00:00.000Z"],
    ["This week", "2026-10-02T15:30:00.000Z"], // the last 7 days
    ["This month", "2026-09-09T15:30:00.000Z"], // the last 30 days
    ["This year", "2026-01-01T00:00:00.000Z"],
  ])("%s starts at %s and ends now", (name, start) => {
    const range = resolveInterval(
      { type: "preset", name } as AffinityInterval,
      [],
      now,
    );
    expect(range.start.toISOString()).toBe(start);
    expect(range.end).toEqual(now);
  });

  it("All starts at the earliest firstListenedAt", () => {
    const range = resolveInterval(
      { type: "preset", name: "All" },
      [new Date("2022-05-01"), new Date("2020-01-02")],
      now,
    );
    expect(range.start).toEqual(new Date("2020-01-02"));
    expect(range.end).toEqual(now);
  });

  it("custom passes its dates through", () => {
    const start = new Date("2026-03-01");
    const end = new Date("2026-04-01");
    expect(resolveInterval({ type: "custom", start, end }, [], now)).toEqual({
      start,
      end,
    });
  });
});
