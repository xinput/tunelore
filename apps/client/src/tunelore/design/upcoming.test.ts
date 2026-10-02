import { describe, expect, it } from "vitest";

import type { EventFeedItem } from "../types";
import { eventDate, selectUpcoming } from "./upcoming";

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

  it("keeps a date-only concert all day on its own (local) day", () => {
    const morning = new Date(2026, 9, 5, 9, 0);
    const out = selectUpcoming([ev("today", "2026-10-05")], morning);
    expect(out.map((e) => e.id)).toEqual(["today"]);
  });
});

describe("eventDate", () => {
  it("reads a date-only value as that local calendar day", () => {
    const d = eventDate("2026-10-05");
    expect([d?.getFullYear(), d?.getMonth(), d?.getDate()]).toEqual([
      2026, 9, 5,
    ]);
  });

  it("reads an offset timestamp as that instant", () => {
    expect(eventDate("2026-10-05T18:30:00Z")?.toISOString()).toBe(
      "2026-10-05T18:30:00.000Z",
    );
  });
});
