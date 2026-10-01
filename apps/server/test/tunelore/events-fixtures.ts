import type { TlEvent } from "../../src/tunelore/models";

export function dedupeFixtureEvent(o: Partial<TlEvent> = {}): TlEvent {
  return {
    id: "e1",
    provider: "ticketmaster",
    artistName: "Radiohead",
    artistId: "rh",
    eventName: "Radiohead",
    performers: [],
    venueName: "V",
    venueCity: "C",
    venueLat: null,
    venueLon: null,
    datetime: "2027-06-14T20:00:00",
    ticketUrl: "https://t",
    eventUrl: null,
    thumbUrl: null,
    ...o,
  };
}
