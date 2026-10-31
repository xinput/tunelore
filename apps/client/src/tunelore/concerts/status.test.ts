import { describe, expect, it } from "vitest";

import type { ConcertListItemDto } from "../types";
import {
  concertStart,
  isAwaitingAnswer,
  listingNote,
  statusLabel,
} from "./status";

function item(
  status: ConcertListItemDto["entry"]["status"],
  date: string,
  endDate: string | null = null,
) {
  return {
    entry: {
      _id: "1",
      eventKey: "eventim:1",
      status,
      score: null,
      notes: "",
      startDate: null,
      endDate: null,
    },
    event: { key: "eventim:1", date, endDate, time: null },
    posterUrl: null,
  } as unknown as ConcertListItemDto;
}

const NOW = new Date(2026, 10, 1, 12); // 1 Nov 2026, local

describe("concert status helpers", () => {
  it("labels statuses", () => {
    expect(statusLabel("planning")).toBe("Planning");
    expect(statusLabel("completed")).toBe("Went");
    expect(statusLabel("dropped")).toBe("Dropped");
  });

  it("asks 'Did you go?' for planning concerts whose last day passed", () => {
    expect(isAwaitingAnswer(item("planning", "2026-10-31"), NOW)).toBe(true);
    expect(isAwaitingAnswer(item("planning", "2026-11-01"), NOW)).toBe(false);
    expect(
      isAwaitingAnswer(item("planning", "2026-10-30", "2026-11-01"), NOW),
    ).toBe(false);
    expect(isAwaitingAnswer(item("completed", "2026-10-31"), NOW)).toBe(false);
  });

  it("concertStart uses 20:00 when the time is unknown", () => {
    expect(concertStart({ date: "2026-11-14", time: null })).toBe(
      "2026-11-14T20:00:00",
    );
    expect(concertStart({ date: "2026-11-14", time: "19:30" })).toBe(
      "2026-11-14T19:30:00",
    );
  });
});

describe("listingNote", () => {
  it("names an Eventim event that is no longer listed", () => {
    expect(listingNote({ source: "eventim", eventimListed: false })).toBe(
      "Not on Eventim anymore",
    );
  });

  it("is null for a listed event or a setlist.fm event", () => {
    expect(listingNote({ source: "eventim", eventimListed: true })).toBeNull();
    expect(
      listingNote({ source: "setlistfm", eventimListed: false }),
    ).toBeNull();
  });
});
