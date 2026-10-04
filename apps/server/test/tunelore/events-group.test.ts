import { describe, expect, it } from "vitest";

import { groupEventsForDisplay } from "../../src/tunelore/events/group";
import { dedupeFixtureEvent as ev } from "./events-fixtures";

describe("groupEventsForDisplay", () => {
  it("leaves a single event alone", () => {
    const [r] = groupEventsForDisplay([ev({ id: "a" })]);
    expect(r).toMatchObject({ id: "a", isFestival: false, festivalName: null });
    expect(r!.artists).toEqual([
      { name: "Radiohead", artistId: "rh", eventIds: ["a"] },
    ]);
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
      { name: "Radiohead", artistId: "rh", eventIds: ["a"] },
      { name: "Portishead", artistId: "ph", eventIds: ["b"] },
    ]);
  });

  it("uses the venue name when no event name differs from its artist", () => {
    const [r] = groupEventsForDisplay([
      ev({ id: "a", artistName: "A", eventName: "A" }),
      ev({ id: "b", artistName: "B", eventName: "B" }),
      ev({ id: "c", artistName: "C", eventName: "C" }),
    ]);
    expect(r!.isFestival).toBe(true);
    expect(r!.festivalName).toBe("V");
  });

  it("treats headliner and support on one Eventim product as one show, not a festival", () => {
    const r = groupEventsForDisplay([
      ev({
        id: "ev_123_iprevail",
        provider: "eventim",
        artistName: "I Prevail",
        artistId: "ip",
        eventName: "I Prevail - The Violent Nature Tour",
        performers: ["I Prevail", "Polaris"],
        thumbUrl: "https://img",
      }),
      ev({
        id: "ev_123_polaris",
        provider: "eventim",
        artistName: "Polaris",
        artistId: "po",
        eventName: "I Prevail - The Violent Nature Tour",
        performers: ["I Prevail", "Polaris"],
      }),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      isFestival: false,
      festivalName: null,
      eventName: "I Prevail - The Violent Nature Tour",
      thumbUrl: "https://img",
    });
    expect(r[0]!.artists.map((a) => a.name)).toEqual(["I Prevail", "Polaris"]);
  });

  it("titles a multi-artist show by the concert, not a Parkticket add-on", () => {
    const [r] = groupEventsForDisplay([
      ev({
        id: "ev_9_iprevail",
        provider: "eventim",
        artistName: "I Prevail",
        eventName: "Parkticket - I Prevail",
      }),
      ev({
        id: "ev_8_polaris",
        provider: "eventim",
        artistName: "Polaris",
        artistId: "po",
        eventName: "I Prevail - The Violent Nature Tour",
      }),
    ]);
    expect(r!.isFestival).toBe(false);
    expect(r!.eventName).toBe("I Prevail - The Violent Nature Tour");
  });

  it("titles a multi-artist show by the plain show, not a seating zone", () => {
    const [r] = groupEventsForDisplay([
      ev({
        id: "ev_9_korn",
        provider: "eventim",
        artistName: "Korn",
        eventName: "Loge / Premiumbereich - koRn - EURO TOUR 2026",
        ticketUrl: "https://t/loge",
      }),
      ev({
        id: "ev_8_architects",
        provider: "eventim",
        artistName: "Architects",
        artistId: "ar",
        eventName: "koRn - EURO TOUR 2026",
        ticketUrl: "https://t/show",
      }),
    ]);
    expect(r!.eventName).toBe("koRn - EURO TOUR 2026");
    expect(r!.ticketUrl).toBe("https://t/show");
  });

  it("collapses the same artist to the plain show, not a seating zone", () => {
    const r = groupEventsForDisplay([
      ev({ id: "loge", eventName: "Loge - Radiohead Tour", ticketUrl: "x" }),
      ev({ id: "show", eventName: "Radiohead Tour", ticketUrl: "y" }),
    ]);
    expect(r.map((e) => e.id)).toEqual(["show"]);
  });

  it("does not call two separate shows at one venue and day a festival", () => {
    const [r] = groupEventsForDisplay([
      ev({ id: "tm_1", artistName: "A", eventName: "A Live" }),
      ev({ id: "tm_2", artistName: "B", eventName: "B Live" }),
    ]);
    expect(r!.isFestival).toBe(false);
    expect(r!.artists).toHaveLength(2);
  });

  it("marks a festival from a long lineup on one product", () => {
    const [r] = groupEventsForDisplay([
      ev({
        id: "ev_9_a",
        provider: "eventim",
        artistName: "A",
        eventName: "Summer Breeze 2027",
        performers: ["A", "B", "C", "D", "E", "F"],
      }),
      ev({
        id: "ev_9_b",
        provider: "eventim",
        artistName: "B",
        eventName: "Summer Breeze 2027",
        performers: ["A", "B", "C", "D", "E", "F"],
      }),
    ]);
    expect(r).toMatchObject({
      isFestival: true,
      festivalName: "Summer Breeze 2027",
    });
  });

  it('does not treat an open-air tour ("Open Airs 2027") as a festival', () => {
    const [r] = groupEventsForDisplay([
      ev({
        id: "ev_7_raf",
        provider: "eventim",
        artistName: "RAF Camora",
        eventName:
          "BONEZ MC & RAF CAMORA - 10 JAHRE PALMEN AUS PLASTIK - OPEN AIRS 2027",
      }),
    ]);
    expect(r!.isFestival).toBe(false);
  });

  it("marks a single artist at a festival-named event as a festival", () => {
    const [r] = groupEventsForDisplay([
      ev({
        id: "ev_5_a",
        provider: "eventim",
        artistName: "A",
        eventName: "Rock im Park Festival",
      }),
    ]);
    expect(r).toMatchObject({
      isFestival: true,
      festivalName: "Rock im Park Festival",
    });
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
