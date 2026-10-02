import { describe, expect, it } from "vitest";

import type { EventFeedItem } from "../types";
import { selectUpcoming } from "./upcoming";

const now = new Date("2026-10-02T12:00:00Z");
const ev = (id: string, datetime: string) =>
  ({ id, datetime }) as unknown as EventFeedItem;

describe("selectUpcoming", () => {
  it("drops concerts that already happened", () => {
    const out = selectUpcoming(
      [ev("past", "2026-09-30T20:00:00Z"), ev("next", "2026-10-03T20:00:00Z")],
      now,
    );
    expect(out.map((e) => e.id)).toEqual(["next"]);
  });

  it("sorts the soonest first and returns at most 3", () => {
    const out = selectUpcoming(
      [
        ev("d", "2026-12-01T20:00:00Z"),
        ev("a", "2026-10-05T20:00:00Z"),
        ev("c", "2026-11-01T20:00:00Z"),
        ev("b", "2026-10-20T20:00:00Z"),
      ],
      now,
    );
    expect(out.map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("returns nothing for an empty feed", () => {
    expect(selectUpcoming([], now)).toEqual([]);
  });
});
