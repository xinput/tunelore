import { describe, expect, it } from "vitest";

import { groupEventsForDisplay } from "../../src/tunelore/events/group";
import { dedupeFixtureEvent as ev } from "./events-fixtures";

describe("groupEventsForDisplay", () => {
  it("leaves a single event alone", () => {
    const [r] = groupEventsForDisplay([ev({ id: "a" })]);
    expect(r).toMatchObject({ id: "a", isFestival: false, festivalName: null });
    expect(r!.artists).toEqual([{ name: "Radiohead", artistId: "rh" }]);
  });

  it("collapses the same artist at one venue/date to the clean event", () => {
    const r = groupEventsForDisplay([
      ev({ id: "park", eventName: "Parkticket - Radiohead" }),
      ev({ id: "clean", eventName: "Radiohead" }),
    ]);
    expect(r.map((e) => e.id)).toEqual(["clean"]);
    expect(r[0]!.isFestival).toBe(false);
  });

  it("falls back to the first event with a ticket url, then the first", () => {
    const withTicket = groupEventsForDisplay([
      ev({ id: "a", eventName: "X", ticketUrl: null }),
      ev({ id: "b", eventName: "Y", ticketUrl: "https://t" }),
    ]);
    expect(withTicket[0]!.id).toBe("b");
    const none = groupEventsForDisplay([
      ev({ id: "a", eventName: "X", ticketUrl: null }),
      ev({ id: "b", eventName: "Y", ticketUrl: null }),
    ]);
    expect(none[0]!.id).toBe("a");
  });

  it("merges two artists at one venue/date into a festival", () => {
    const [r] = groupEventsForDisplay([
      ev({
        id: "a",
        artistName: "Radiohead",
        artistId: "rh",
        eventName: "Radiohead",
        ticketUrl: null,
      }),
      ev({
        id: "b",
        artistName: "Portishead",
        artistId: "ph",
        eventName: "Open Air 2027",
        thumbUrl: "https://img",
        ticketUrl: "https://t2",
      }),
    ]);
    expect(r).toMatchObject({
      isFestival: true,
      festivalName: "Open Air 2027",
      id: "festival_V_2027-06-14",
      artistName: "Radiohead · Portishead",
      artistId: null,
      thumbUrl: "https://img",
      ticketUrl: "https://t2",
    });
    expect(r!.artists).toEqual([
      { name: "Radiohead", artistId: "rh" },
      { name: "Portishead", artistId: "ph" },
    ]);
  });

  it("uses the venue name when no event name differs from its artist", () => {
    const [r] = groupEventsForDisplay([
      ev({ id: "a", artistName: "A", eventName: "A" }),
      ev({ id: "b", artistName: "B", eventName: "B" }),
    ]);
    expect(r!.festivalName).toBe("V");
  });

  it("groups venues case-insensitively and per day", () => {
    const r = groupEventsForDisplay([
      ev({ id: "a", artistName: "A", eventName: "A", venueName: "Arena" }),
      ev({ id: "b", artistName: "B", eventName: "B", venueName: "ARENA" }),
      ev({
        id: "c",
        artistName: "C",
        eventName: "C",
        venueName: "Arena",
        datetime: "2027-06-15T20:00:00",
      }),
    ]);
    expect(r).toHaveLength(2);
  });

  it("sorts output by datetime", () => {
    const r = groupEventsForDisplay([
      ev({ id: "late", venueName: "X", datetime: "2027-08-01T20:00:00" }),
      ev({ id: "early", venueName: "Y", datetime: "2027-06-01T20:00:00" }),
    ]);
    expect(r.map((e) => e.id)).toEqual(["early", "late"]);
  });
});
