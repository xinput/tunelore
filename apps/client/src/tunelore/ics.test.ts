import { describe, expect, it } from "vitest";

import { buildIcs, foldLine, icsTimes } from "./ics";
import type { EventFeedItem } from "./types";

describe("icsTimes", () => {
  it("writes a time without zone as floating venue time", () => {
    expect(icsTimes("2026-11-01T20:00:00")).toEqual({
      start: "20261101T200000",
      end: "20261101T230000",
    });
  });

  it("rolls the end over midnight", () => {
    expect(icsTimes("2026-12-31T22:30:00").end).toBe("20270101T013000");
  });

  it("keeps an instant with Z or an offset in UTC", () => {
    expect(icsTimes("2026-11-01T19:00:00Z")).toEqual({
      start: "20261101T190000Z",
      end: "20261101T220000Z",
    });
    expect(icsTimes("2026-11-01T20:00:00+01:00").start).toBe(
      "20261101T190000Z",
    );
  });
});

describe("foldLine", () => {
  it("leaves short lines alone", () => {
    expect(foldLine("SUMMARY:Korn")).toBe("SUMMARY:Korn");
  });

  it("folds at 75 octets, counting UTF-8 bytes", () => {
    const line = `DESCRIPTION:${"ä".repeat(60)}`;
    const parts = foldLine(line).split("\r\n");
    const bytes = (s: string) => new TextEncoder().encode(s).length;
    expect(bytes(parts[0]!)).toBeLessThanOrEqual(75);
    for (const p of parts.slice(1)) {
      expect(p.startsWith(" ")).toBe(true);
      expect(bytes(p)).toBeLessThanOrEqual(75);
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });
});

describe("buildIcs", () => {
  it("uses floating venue time and folded lines", () => {
    const ics = buildIcs({
      id: "ev_1_korn",
      artistName: "Korn",
      eventName: "Korn",
      performers: ["Korn"],
      isFestival: false,
      venueName: "Mitsubishi Electric Halle",
      venueCity: "Düsseldorf",
      datetime: "2026-11-01T20:00:00",
      ticketUrl: `https://www.eventim.de/event/${"x".repeat(100)}/`,
      eventUrl: null,
    } as unknown as EventFeedItem);
    expect(ics).toContain("DTSTART:20261101T200000\r\n");
    for (const line of ics.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });
});
