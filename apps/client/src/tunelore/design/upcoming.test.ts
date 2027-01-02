import { describe, expect, it } from "vitest";

import type { ConcertListItemDto, EventFeedItem } from "../types";
import { eventDate, mergeUpcoming, selectUpcoming } from "./upcoming";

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

describe("mergeUpcoming", () => {
  it("keeps a tracked concert until the end of its day", () => {
    const at = (day: number, h: number) => new Date(2026, 9, day, h);
    const show = [tracked("manual:1", "2026-10-05", "20:00")];
    expect(mergeUpcoming(show, [], at(5, 21))).toHaveLength(1);
    expect(mergeUpcoming(show, [], at(6, 1))).toHaveLength(0);
  });

  const tracked = (key: string, date: string, time: string | null = null) =>
    ({
      entry: { _id: key, status: "planning" },
      event: {
        key,
        title: key,
        date,
        endDate: null,
        time,
        venueName: "V",
        city: "C",
      },
      posterUrl: null,
    }) as unknown as ConcertListItemDto;
  const found = (id: string, datetime: string) =>
    ({
      id,
      datetime,
      artistName: id,
      venueName: "V",
      venueCity: "C",
      isFestival: false,
      festivalName: null,
      eventName: id,
    }) as unknown as EventFeedItem;

  it("puts tracked concerts first, then fills with discovered ones", () => {
    const out = mergeUpcoming(
      [tracked("eventim:2", "2026-12-01")],
      [
        found("ev_1_a", "2026-10-05T20:00:00"),
        found("ev_3_b", "2026-10-06T20:00:00"),
      ],
      now,
      3,
    );
    expect(out.map((i) => [i.key, i.going])).toEqual([
      ["eventim:2", true],
      ["ev_1_a", false],
      ["ev_3_b", false],
    ]);
    expect(out[0]!.href).toBe("/concerts/eventim%3A2");
  });

  it("does not repeat a discovered event the user tracks", () => {
    const out = mergeUpcoming(
      [tracked("eventim:1", "2026-10-05", "20:00")],
      [found("ev_1_a", "2026-10-05T20:00:00")],
      now,
      3,
    );
    expect(out.map((i) => i.key)).toEqual(["eventim:1"]);
  });

  it("respects max and drops past tracked concerts", () => {
    const out = mergeUpcoming(
      [tracked("eventim:9", "2026-09-01"), tracked("eventim:2", "2026-12-01")],
      [
        found("ev_1_a", "2026-10-05T20:00:00"),
        found("ev_3_b", "2026-10-06T20:00:00"),
      ],
      now,
      2,
    );
    expect(out.map((i) => i.key)).toEqual(["eventim:2", "ev_1_a"]);
  });
});
