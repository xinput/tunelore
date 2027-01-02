import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  dedupeArtists,
  dedupeStoredLineups,
  isDue,
  promoteFestival,
  refreshSetlists,
  runSetlistSync,
  syncEvent,
} from "../../../src/tunelore/concerts/setlists";
import type { ConcertEvent } from "../../../src/tunelore/concerts/types";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { jsonResponse, stubFetch, useMemoryMongo } from "../helpers";
import { eventDoc, fixture } from "./fixtures";

useMemoryMongo();

const TZ = "Europe/Berlin";
const DAY = fixture("setlistfm_event_gelsenkirchen.json");

function ev(o: Partial<ConcertEvent> = {}): ConcertEvent {
  return {
    ...(eventDoc("eventim:1") as ConcertEvent),
    date: "2024-07-31",
    endDate: null,
    time: null,
    isFestival: false,
    hiddenVenues: [],
    city: "Gelsenkirchen",
    setlistfmVenueId: "4bd78fbe",
    artists: [{ name: "Rammstein", mbid: "", headliner: true }],
    setlists: {},
    setlistsCheckedAt: null,
    setlistsLastUpdated: null,
    ...o,
  };
}

async function stored(o: Partial<ConcertEvent> = {}) {
  const e = await ConcertEventModel.create(ev(o));
  await ConcertModel.create({
    userId: new Types.ObjectId(),
    eventKey: e.key,
    status: "completed",
    startDate: new Date("2024-07-31T18:00:00Z"),
  });
  return e.toObject() as ConcertEvent;
}

function withLastUpdated(value: string) {
  return {
    ...DAY,
    setlist: DAY.setlist.map((s: any) => ({ ...s, lastUpdated: value })),
  };
}

beforeEach(() => {
  vi.stubEnv("SETLISTFM_API_KEY", "k");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("isDue", () => {
  it.each([
    [1, true],
    [2, false],
    [3, true],
    [30, true],
    [31, false],
  ])("on day +%i after a check on day +%i-1 is %s", (offset, due) => {
    const today = new Date(Date.UTC(2024, 6, 31 + offset))
      .toISOString()
      .slice(0, 10);
    const checked = new Date(Date.UTC(2024, 6, 31 + offset - 1, 12));
    expect(isDue(ev({ setlistsCheckedAt: checked }), today, TZ)).toBe(due);
  });

  it("is due once a check day passed without a check", () => {
    expect(isDue(ev(), "2024-08-05", TZ)).toBe(true);
    expect(isDue(ev(), "2024-07-31", TZ)).toBe(false);
  });

  it("counts from the last day of a festival", () => {
    expect(isDue(ev({ endDate: "2024-08-02" }), "2024-08-02", TZ)).toBe(false);
    expect(isDue(ev({ endDate: "2024-08-02" }), "2024-08-03", TZ)).toBe(true);
  });
});

describe("syncEvent", () => {
  it("stores the bill's setlists and adds support acts", async () => {
    stubFetch(() => jsonResponse(DAY));
    const e = await stored();
    expect(await syncEvent(e, new Date())).toBe("updated");
    const after = (await ConcertEventModel.findOne({ key: e.key }).lean())!;
    expect(Object.keys(after.setlists)).toEqual(["Rammstein", "ABÉLARD"]);
    expect(after.artists.map((a) => a.name)).toEqual(["Rammstein", "ABÉLARD"]);
    expect(after.setlistsCheckedAt).not.toBeNull();
    expect(after.setlistsLastUpdated).not.toBeNull();
  });

  it("replaces setlists only when lastUpdated is newer", async () => {
    stubFetch(() =>
      jsonResponse(withLastUpdated("2024-08-01T10:00:00.000+0000")),
    );
    const e = await stored();
    await syncEvent(e, new Date());
    stubFetch(() =>
      jsonResponse(withLastUpdated("2024-07-01T10:00:00.000+0000")),
    );
    const again = (await ConcertEventModel.findOne({ key: e.key }).lean())!;
    expect(await syncEvent(again, new Date())).toBe("unchanged");
    stubFetch(() =>
      jsonResponse(withLastUpdated("2024-09-01T10:00:00.000+0000")),
    );
    expect(await syncEvent(again, new Date())).toBe("updated");
  });

  it("finds the venue through the acts first", async () => {
    const f = stubFetch((url) =>
      url.pathname.endsWith("/search/artists")
        ? jsonResponse(fixture("setlistfm_artists_rammstein.json"))
        : jsonResponse(DAY),
    );
    const e = await stored({ setlistfmVenueId: "" });
    await syncEvent(e, new Date());
    const after = (await ConcertEventModel.findOne({ key: e.key }).lean())!;
    expect(after.setlistfmVenueId).toBe("4bd78fbe");
    expect(after.country).toBe("DE");
    expect(
      f.mock.calls.some(
        (c) =>
          new URL(c[0] as string).searchParams.get("venueId") === "4bd78fbe",
      ),
    ).toBe(true);
  });

  it("provider error leaves event untouched", async () => {
    stubFetch(() => new Response("", { status: 429 }));
    const e = await stored();
    expect(await syncEvent(e, new Date())).toBe("error");
    const after = (await ConcertEventModel.findOne({ key: e.key }).lean())!;
    expect(after.setlistsCheckedAt).toBeNull();
    expect(after.setlists).toEqual({});
  });

  it("festival collects the city's day and skips hidden venues", async () => {
    const p1 = fixture("setlistfm_festival_day_p1.json");
    const p2 = fixture("setlistfm_festival_day_p2.json");
    stubFetch((url) =>
      jsonResponse(url.searchParams.get("p") === "2" ? p2 : p1),
    );
    const hidden = p1.setlist[0].venue.id as string;
    const e = await stored({
      isFestival: true,
      city: p1.setlist[0].venue.city.name,
      date: p1.setlist[0].eventDate.split("-").reverse().join("-"),
      hiddenVenues: [hidden],
    });
    await syncEvent(e, new Date());
    const after = (await ConcertEventModel.findOne({ key: e.key }).lean())!;
    const venues = new Set(
      Object.values(after.setlists).map((s) => s.venue_id),
    );
    expect(venues.has(hidden)).toBe(false);
    expect(Object.keys(after.setlists).length).toBeGreaterThan(0);
  });
});

describe("syncEvent for a festival named by hand", () => {
  it("reads its own venue, not every show in the city", async () => {
    const f = stubFetch(() => jsonResponse(DAY));
    const e = await stored({
      isFestival: true,
      title: "Vainstream Rockfest 2026",
      originalTitle: "Rise Against - Europe 2026",
    });
    await syncEvent(e, new Date());
    const url = new URL(f.mock.calls[0]![0] as string);
    expect(url.searchParams.get("venueId")).toBe("4bd78fbe");
    expect(url.searchParams.get("cityName")).toBeNull();
  });
});

describe("manual festivals", () => {
  const empty = { setlist: [], total: 0, page: 1, itemsPerPage: 20 };
  const festival = (o: Partial<ConcertEvent>) =>
    stored({
      key: "manual:f",
      isFestival: true,
      setlistfmVenueId: "",
      artists: [],
      ...o,
    });

  it("ends for a festival without a real last day", async () => {
    const f = stubFetch(() => jsonResponse(empty));
    const e = await festival({ date: "9999-12-20", endDate: "9999-12-31" });
    expect(await syncEvent(e, new Date())).toBe("unchanged");
    expect(f.mock.calls.length).toBeLessThanOrEqual(14);
  });

  it("does not search the whole world without a city", async () => {
    const f = stubFetch(() => jsonResponse(DAY));
    const e = await festival({ city: "" });
    expect(await syncEvent(e, new Date())).toBe("unchanged");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("runSetlistSync", () => {
  it("checks due events with a planning or completed entry only", async () => {
    stubFetch(() => jsonResponse(DAY));
    await stored();
    await ConcertEventModel.create(ev({ key: "eventim:orphan" }));
    const r = await runSetlistSync(new Date("2024-08-05T10:00:00Z"));
    expect(r).toEqual({ checked: 1, updated: 1, errors: 0 });
  });

  it("goes on after an event with an impossible date", async () => {
    stubFetch(() => jsonResponse(DAY));
    await stored({ key: "manual:bad", date: "2024-13-01", endDate: null });
    await stored();
    await ConcertEventModel.updateOne(
      { key: "manual:bad" },
      { $set: { date: "2023-13-01" } },
    );
    const r = await runSetlistSync(new Date("2024-08-05T10:00:00Z"));
    expect(r).toEqual({ checked: 1, updated: 1, errors: 1 });
  });
});

describe("refreshSetlists", () => {
  it("is limited to once per 5 minutes", async () => {
    stubFetch(() => jsonResponse(DAY));
    const now = new Date("2024-08-05T10:00:00Z");
    const e = await stored({
      setlistsCheckedAt: new Date(now.getTime() - 2 * 60_000),
    });
    expect(await refreshSetlists(e.key, now)).toBe("too-soon");
    expect(
      await refreshSetlists(e.key, new Date(now.getTime() + 4 * 60_000)),
    ).toBe("updated");
  });

  it("is disabled without a setlist.fm key", async () => {
    vi.stubEnv("SETLISTFM_API_KEY", "");
    const e = await stored();
    expect(await refreshSetlists(e.key, new Date())).toBe("disabled");
  });
});

describe("promoteFestival", () => {
  it("turns a tracked setlist.fm stage into a festival and collects the day", async () => {
    const p1 = fixture("setlistfm_festival_day_p1.json");
    stubFetch(() => jsonResponse({ ...p1, total: p1.setlist.length }));
    const e = await stored({
      key: "setlistfm:s_2024-06-07",
      source: "setlistfm",
      venueName: "Utopia Stage",
      city: p1.setlist[0].venue.city.name,
    });
    await promoteFestival(e.key, new Date());
    const after = (await ConcertEventModel.findOne({ key: e.key }).lean())!;
    expect(after.isFestival).toBe(true);
    expect(after.setlistsCheckedAt).not.toBeNull();
  });

  it("leaves a club show alone", async () => {
    const f = stubFetch(() => jsonResponse(DAY));
    const e = await stored({
      key: "setlistfm:v_2024-07-31",
      source: "setlistfm",
    });
    await promoteFestival(e.key, new Date());
    expect(f).not.toHaveBeenCalled();
  });
});

describe("dedupeArtists", () => {
  const row = (name: string, headliner = false, mbid = "") => ({
    name,
    headliner,
    mbid,
  });

  it("merges acts that differ only in case, keeping the headliner and setlist.fm's spelling", () => {
    const artists = [
      row("Erra", true),
      row("Aviana"),
      row("Currents"),
      row("ERRA", false, "mbid-erra"),
    ];
    expect(dedupeArtists(artists, ["ERRA", "Currents"])).toBe(true);
    expect(artists).toEqual([
      row("ERRA", true, "mbid-erra"),
      row("Aviana"),
      row("Currents"),
    ]);
  });

  it("leaves a lineup without duplicates alone", () => {
    const artists = [row("Erra", true), row("Aviana")];
    expect(dedupeArtists(artists, ["ERRA"])).toBe(false);
    expect(artists).toEqual([row("Erra", true), row("Aviana")]);
  });
});

describe("dedupeStoredLineups", () => {
  it("fixes stored events with a duplicate act", async () => {
    await ConcertEventModel.create(
      eventDoc("eventim:9", {
        artists: [
          { name: "Erra", mbid: "", headliner: true },
          { name: "ERRA", mbid: "", headliner: false },
        ],
      }),
    );
    expect(await dedupeStoredLineups()).toBe(1);
    const e = await ConcertEventModel.findOne({ key: "eventim:9" }).lean();
    expect(e?.artists.map((a) => [a.name, a.headliner])).toEqual([
      ["Erra", true],
    ]);
    expect(await dedupeStoredLineups()).toBe(0);
  });
});
