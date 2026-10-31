import { describe, expect, it } from "vitest";

import type { SfmSetlist } from "../../../src/tunelore/concerts/setlistfm";
import {
  defaultEntry,
  fromEventimProduct,
  fromSetlistfmBill,
  fromTlEvent,
  headlinerRank,
  startsAt,
} from "../../../src/tunelore/concerts/snapshot";
import { eventFixture, eventimProduct } from "../helpers";
import { fixture } from "./fixtures";

const TZ = "Europe/Berlin";

function bill(): SfmSetlist[] {
  return fixture("setlistfm_event_gelsenkirchen.json").setlist;
}

function act(name: string, songs: number, tour: string): SfmSetlist {
  const base = bill()[0]!;
  return {
    ...base,
    id: `id-${name}`,
    artist: { name, mbid: `mbid-${name}` },
    tour: tour ? { name: tour } : undefined,
    sets: {
      set: [
        { song: Array.from({ length: songs }, (_, i) => ({ name: `S${i}` })) },
      ],
    },
  };
}

function product(o: Record<string, unknown> = {}) {
  const p = eventimProduct("99000001", "KoRn", ["KoRn", "Architects"], {
    date: "2026-11-14",
  }) as any;
  p.typeAttributes.liveEntertainment.startDate = "2026-11-14T19:00:00+01:00";
  return { ...p, ...o };
}

describe("headliner rank", () => {
  it("named in the tour beats having a tour beats song count", () => {
    expect(
      headlinerRank("Paleface Swiss", "Paleface Swiss Europe 2026", 12),
    ).toEqual([true, true, 12]);
    expect(headlinerRank("Static Dress", "Europe 2026", 20)).toEqual([
      false,
      true,
      20,
    ]);
    expect(headlinerRank("X", "", 20)).toEqual([false, false, 20]);
  });

  it("Paleface Swiss beats a longer support set", () => {
    const snap = fromSetlistfmBill([
      act("Static Dress", 14, ""),
      act("Paleface Swiss", 12, "Cursed Tour 2026"),
    ]);
    expect(snap.title).toBe("Paleface Swiss - Cursed Tour 2026");
    expect(snap.artists.find((a) => a.headliner)?.name).toBe("Paleface Swiss");
    expect(snap.artists.map((a) => a.name)).toEqual([
      "Paleface Swiss",
      "Static Dress",
    ]);
  });
});

describe("setlist.fm snapshot", () => {
  it("gelsenkirchen fixture builds the full bill", () => {
    const snap = fromSetlistfmBill(bill());
    expect(snap.key).toBe("setlistfm:4bd78fbe_2024-07-31");
    expect(snap.sourceId).toBe("4bd78fbe_2024-07-31");
    expect(snap.title).toBe("Rammstein - Stadium Tour");
    expect(snap.artists).toEqual([
      expect.objectContaining({ name: "Rammstein", headliner: true }),
      expect.objectContaining({ name: "ABÉLARD", headliner: false }),
    ]);
    expect(snap.date).toBe("2024-07-31");
    expect(snap.country).toBe("DE");
    expect(snap.setlistfmVenueId).toBe("4bd78fbe");
    expect(snap.tourName).toBe("Stadium Tour");
    expect(snap.info).toContain("Final show");
    expect(snap.lat).not.toBeNull();
    expect(snap.isFestival).toBe(false);
    expect(snap.posterUrl).toBeNull();
    expect(Object.keys(snap.setlists)).toEqual(["Rammstein", "ABÉLARD"]);
  });

  it("keeps only attended acts when asked", () => {
    const snap = fromSetlistfmBill(bill(), { attendedOnly: ["ABÉLARD"] });
    expect(Object.keys(snap.setlists)).toEqual(["ABÉLARD"]);
  });
});

describe("Eventim snapshot", () => {
  it("normalizes a full product", () => {
    const snap = fromEventimProduct(product())!;
    expect(snap.key).toBe("eventim:99000001");
    expect(snap.title).toBe("KoRn");
    expect(snap.date).toBe("2026-11-14");
    expect(snap.time).toBe("19:00");
    expect(snap.endDate).toBeNull();
    expect(snap.isFestival).toBe(false);
    expect(snap.artists.map((a) => [a.name, a.headliner])).toEqual([
      ["KoRn", true],
      ["Architects", false],
    ]);
    expect(snap.ticketUrl).toBe("https://www.eventim.de/event/99000001/");
    expect(snap.posterUrl).toBe("https://cdn.eventim.de/99000001.jpg");
    expect(snap.venueName).toBe("Test Venue");
  });

  it("has no time when only a date is given", () => {
    const p = product();
    p.typeAttributes.liveEntertainment.startDate = "2026-12-01";
    expect(fromEventimProduct(p)!.time).toBeNull();
  });

  it("keeps the festival name when the title starts with it", () => {
    const p = product({
      name: "Rock am Ring 2027",
      attractions: [{ name: "Rock am Ring" }, { name: "Slipknot" }],
    });
    p.typeAttributes.liveEntertainment.endDate = "2026-11-16T23:00:00+01:00";
    expect(fromEventimProduct(p)!.artists.map((a) => a.name)).toEqual([
      "Rock am Ring",
      "Slipknot",
    ]);
  });

  it("detects a multi-day product as festival and drops the festival name", () => {
    const p = product({
      name: "Wochenendticket 2027",
      attractions: [
        { name: "Rock am Ring" },
        { name: "Slipknot" },
        { name: "Bring Me The Horizon" },
      ],
    });
    p.typeAttributes.liveEntertainment.startDate = "2027-06-04T11:59:00+02:00";
    p.typeAttributes.liveEntertainment.endDate = "2027-06-06T23:00:00+02:00";
    const snap = fromEventimProduct(p)!;
    expect(snap.isFestival).toBe(true);
    expect(snap.endDate).toBe("2027-06-06");
    expect(snap.artists.map((a) => a.name)).toEqual([
      "Slipknot",
      "Bring Me The Horizon",
    ]);
    expect(snap.artists.every((a) => !a.headliner)).toBe(true);
  });

  it("keeps the act of a multi-day run named after it", () => {
    const p = product({ name: "KoRn - EURO TOUR" });
    p.typeAttributes.liveEntertainment.endDate = "2026-11-16T23:00:00+01:00";
    expect(fromEventimProduct(p)!.artists[0]!.name).toBe("KoRn");
  });

  it("rejects a product without a date", () => {
    const p = product();
    p.typeAttributes.liveEntertainment.startDate = "";
    expect(fromEventimProduct(p)).toBeNull();
  });

  it("builds a snapshot from a discovered event", () => {
    const e = eventFixture("ev_99000001_korn", {
      provider: "eventim",
      eventName: "KoRn - Live 2026",
      performers: ["KoRn", "Architects"],
      datetime: "2026-11-14T19:00:00",
    });
    const snap = fromTlEvent(e)!;
    expect(snap.key).toBe("eventim:99000001");
    expect(snap.title).toBe("KoRn - Live 2026");
    expect(snap.time).toBe("19:00");
    expect(snap.artists[0]).toEqual({
      name: "KoRn",
      mbid: "",
      headliner: true,
    });
  });

  it("does not build a snapshot from a non-Eventim discovery", () => {
    expect(
      fromTlEvent(eventFixture("tm_1", { provider: "ticketmaster" })),
    ).toBeNull();
  });
});

describe("start times and default entries", () => {
  it("startsAt uses 20:00 local on DST day", () => {
    expect(startsAt({ date: "2026-03-29", time: null }, TZ).toISOString()).toBe(
      "2026-03-29T18:00:00.000Z",
    );
    expect(
      startsAt({ date: "2026-01-29", time: "19:30" }, TZ).toISOString(),
    ).toBe("2026-01-29T18:30:00.000Z");
  });

  it("defaultEntry: past show is completed ending 23:00 local on the last day", () => {
    const snap = fromSetlistfmBill(bill());
    const e = defaultEntry(
      { ...snap, date: "2026-01-29", endDate: "2026-01-30", time: null },
      new Date("2026-02-10T12:00:00Z"),
      TZ,
    );
    expect(e.status).toBe("completed");
    expect(e.startDate?.toISOString()).toBe("2026-01-29T19:00:00.000Z");
    expect(e.endDate?.toISOString()).toBe("2026-01-30T22:00:00.000Z");
  });

  it("defaultEntry: upcoming show is planning without dates", () => {
    const snap = fromSetlistfmBill(bill());
    const e = defaultEntry(
      { ...snap, date: "2026-12-01" },
      new Date("2026-11-01T12:00:00Z"),
      TZ,
    );
    expect(e).toEqual({ status: "planning", startDate: null, endDate: null });
  });

  it("defaultEntry: today's show is still upcoming", () => {
    const snap = fromSetlistfmBill(bill());
    const e = defaultEntry(
      { ...snap, date: "2026-11-01" },
      new Date("2026-11-01T10:00:00Z"),
      TZ,
    );
    expect(e.status).toBe("planning");
  });
});
