import { describe, expect, it } from "vitest";

import type { ConcertListItemDto } from "../types";
import {
  concertStart,
  hasStarted,
  initials,
  isAwaitingAnswer,
  isPast,
  listingNote,
  scoreFromStars,
  starsFromScore,
  statusLabel,
  whenLabel,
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

const at = (iso: string) => new Date(`${iso}T12:00:00`);
const ev = (date: string, endDate: string | null = null) => ({ date, endDate });

describe("isPast", () => {
  it("is false on the day of the show and true the day after", () => {
    expect(isPast(ev("2026-11-21"), at("2026-11-21"))).toBe(false);
    expect(isPast(ev("2026-11-21"), at("2026-11-22"))).toBe(true);
  });

  it("uses the last day of a festival", () => {
    const fest = ev("2026-06-05", "2026-06-07");
    expect(isPast(fest, at("2026-06-07"))).toBe(false);
    expect(isPast(fest, at("2026-06-08"))).toBe(true);
  });
});

describe("whenLabel", () => {
  it.each([
    ["2026-11-21", "Today"],
    ["2026-11-22", "Tomorrow"],
    ["2026-12-01", "In 10 days"],
    ["2026-12-12", "In 3 weeks"],
    ["2027-03-21", "In 4 months"],
    ["2026-11-20", "Yesterday"],
    ["2026-11-16", "5 days ago"],
    ["2026-10-24", "4 weeks ago"],
    ["2026-05-21", "6 months ago"],
    ["2024-11-01", "2 years ago"],
  ])("%s is %s on 2026-11-21", (date, label) => {
    expect(whenLabel(ev(date), at("2026-11-21"))).toBe(label);
  });

  it("is Now on during a festival", () => {
    expect(whenLabel(ev("2026-11-20", "2026-11-22"), at("2026-11-21"))).toBe(
      "Now on",
    );
  });
});

describe("stars and score", () => {
  it("shows a score out of 10 as stars out of 5", () => {
    expect(starsFromScore(9)).toBe(4.5);
    expect(starsFromScore(null)).toBeNull();
  });

  it("stores stars as a score out of 10", () => {
    expect(scoreFromStars(4.5)).toBe(9);
    expect(scoreFromStars(null)).toBeNull();
  });
});

describe("initials", () => {
  it.each([
    ["Glass Harbor", "GH"],
    ["NOVELISTS", "NO"],
    ["156/Silence", "15"],
    ["The Devil Wears Prada", "TD"],
    ["", "?"],
  ])("%s gives %s", (name, out) => {
    expect(initials(name)).toBe(out);
  });
});

describe("hasStarted", () => {
  it("is true from the first day on", () => {
    expect(hasStarted(ev("2026-11-21"), at("2026-11-20"))).toBe(false);
    expect(hasStarted(ev("2026-11-21"), at("2026-11-21"))).toBe(true);
    expect(hasStarted(ev("2026-11-21"), at("2027-01-01"))).toBe(true);
  });
});
