import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deduplicateEvents } from "../../src/tunelore/events/dedupe";
import {
  fetchEventimEvents,
  normalizeEventimEvent,
} from "../../src/tunelore/events/eventim";
import { withinRadius } from "../../src/tunelore/events/geo";
import {
  fetchJambaseEvents,
  jambaseBillingPeriod,
  normalizeJambaseEvent,
  refundJambaseQuota,
  takeJambaseQuota,
} from "../../src/tunelore/events/jambase";
import { pickThumbUrl } from "../../src/tunelore/events/thumb";
import { fetchTicketmasterEvents } from "../../src/tunelore/events/ticketmaster";
import { getGlobal, GlobalModel } from "../../src/tunelore/models";
import { dedupeFixtureEvent as ev } from "./events-fixtures";
import {
  eventimProduct,
  jsonResponse,
  stubFetch,
  useMemoryMongo,
} from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

beforeEach(() => {
  delete process.env.TICKETMASTER_API_KEY;
  delete process.env.JAMBASE_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TICKETMASTER_API_KEY;
  delete process.env.JAMBASE_API_KEY;
});

function tmEvent(
  id: string,
  attractionName: string,
  cityName: string,
  lat: number,
  lon: number,
  datetime: string,
  ticketUrl: string,
) {
  return {
    id,
    name: attractionName,
    url: ticketUrl,
    dates: { start: { dateTime: datetime } },
    _embedded: {
      venues: [
        {
          name: "Test Venue",
          city: { name: cityName },
          location: { latitude: String(lat), longitude: String(lon) },
        },
      ],
      attractions: [
        {
          name: attractionName,
          images: [
            {
              url: "https://img.test/thumb.jpg",
              ratio: "4_3",
              width: 305,
              height: 203,
            },
          ],
        },
      ],
    },
  };
}

function jbEvent(
  identifier: string,
  artistName: string,
  city: string,
  lat: number,
  lon: number,
  startDate: string,
  startTime: string | null,
  ticketUrl: string | null,
) {
  return {
    identifier,
    startDate,
    startTime,
    performer: [
      {
        name: artistName,
        image: [{ url: "https://img.test/jb-thumb.jpg", width: 300 }],
      },
    ] as { name: string; image: unknown }[],
    location: {
      name: "JB Test Venue",
      address: { addressLocality: city },
      geo: { latitude: lat, longitude: lon },
    },
    offers: ticketUrl
      ? [{ name: "Tickets", url: ticketUrl, category: "Tickets" }]
      : [],
    url: `https://www.jambase.com/show/${identifier}`,
  };
}

const tmPage = (events: unknown[], totalPages = 1) =>
  jsonResponse({ _embedded: { events }, page: { totalPages } });

describe("withinRadius", () => {
  it("is false when coordinates are missing", () => {
    expect(withinRadius({ venueLat: null, venueLon: 6 }, 51, 6, 100)).toBe(
      false,
    );
    expect(withinRadius({ venueLat: 51, venueLon: null }, 51, 6, 100)).toBe(
      false,
    );
  });
  it("compares distance to radius", () => {
    expect(
      withinRadius({ venueLat: 51.22, venueLon: 6.77 }, 51.22, 6.77, 65),
    ).toBe(true);
    expect(
      withinRadius({ venueLat: 40.71, venueLon: -74 }, 51.22, 6.77, 65),
    ).toBe(false);
  });
});

describe("Ticketmaster matching (filterByFollowedArtists)", () => {
  it("keeps events matching watched artists (case-insensitive) with artistId", async () => {
    process.env.TICKETMASTER_API_KEY = "k";
    stubFetch(() =>
      tmPage([
        tmEvent(
          "1",
          "Radiohead",
          "Düsseldorf",
          51.2277,
          6.7735,
          "2027-06-14T18:00:00Z",
          "https://tm.test/1",
        ),
        tmEvent(
          "2",
          "Unknown Band",
          "Köln",
          51.0,
          6.96,
          "2027-07-01T18:00:00Z",
          "https://tm.test/2",
        ),
      ]),
    );
    const result = await fetchTicketmasterEvents(51.2, 6.7, 65, [
      { id: "rh", name: "radiohead" },
      { id: "ph", name: "Portishead" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe("tm_1");
    expect(result[0]!.provider).toBe("ticketmaster");
    expect(result[0]!.artistName).toBe("Radiohead");
    expect(result[0]!.artistId).toBe("rh");
    expect(result[0]!.eventUrl).toBe("https://tm.test/1");
    expect(result[0]!.thumbUrl).toBe("https://img.test/thumb.jpg");
    expect(result[0]!.performers).toEqual(["Radiohead"]);
  });

  it("returns empty array when nothing matches", async () => {
    process.env.TICKETMASTER_API_KEY = "k";
    stubFetch(() =>
      tmPage([
        tmEvent(
          "1",
          "Not Followed",
          "City",
          0,
          0,
          "2027-01-01T00:00:00Z",
          "https://t",
        ),
      ]),
    );
    expect(
      await fetchTicketmasterEvents(1, 1, 65, [{ id: "r", name: "Radiohead" }]),
    ).toEqual([]);
  });

  it("returns empty array for empty input", async () => {
    process.env.TICKETMASTER_API_KEY = "k";
    stubFetch(() => jsonResponse({ page: { totalPages: 1 } }));
    expect(
      await fetchTicketmasterEvents(1, 1, 65, [{ id: "r", name: "Radiohead" }]),
    ).toEqual([]);
  });

  it("stores missing venue coordinates as null", async () => {
    process.env.TICKETMASTER_API_KEY = "k";
    const e = tmEvent("1", "Radiohead", "X", 0, 0, "2027-06-14T18:00:00Z", "u");
    delete (e._embedded.venues[0] as { location?: unknown }).location;
    stubFetch(() => tmPage([e]));
    const [r] = await fetchTicketmasterEvents(1, 1, 65, [
      { id: "r", name: "Radiohead" },
    ]);
    expect(r!.venueLat).toBeNull();
    expect(r!.venueLon).toBeNull();
  });
});

describe("pickThumbUrl", () => {
  it("returns smallest 4_3 image url", () => {
    expect(
      pickThumbUrl([
        { url: "https://img/large.jpg", ratio: "4_3", width: 1024 },
        { url: "https://img/small.jpg", ratio: "4_3", width: 305 },
        { url: "https://img/wide.jpg", ratio: "16_9", width: 200 },
      ]),
    ).toBe("https://img/small.jpg");
  });
  it("returns null for empty images", () => {
    expect(pickThumbUrl([])).toBeNull();
    expect(pickThumbUrl(null)).toBeNull();
  });
  it("returns string url directly", () => {
    expect(pickThumbUrl("https://img/direct.jpg")).toBe(
      "https://img/direct.jpg",
    );
  });
  it("returns url from single ImageObject", () => {
    expect(pickThumbUrl({ url: "https://img/single.jpg", width: 300 })).toBe(
      "https://img/single.jpg",
    );
  });
});

describe("fetchTicketmasterEvents (fetchNearbyEvents)", () => {
  const rh = [{ id: "rh", name: "Radiohead" }];

  it("returns empty array when TICKETMASTER_API_KEY not set", async () => {
    const f = stubFetch(() => tmPage([]));
    expect(await fetchTicketmasterEvents(51.2217, 6.7762, 65, rh)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it("sends the Spotinews query params", async () => {
    process.env.TICKETMASTER_API_KEY = "test_key";
    const f = stubFetch(() =>
      tmPage([
        tmEvent(
          "evt1",
          "Radiohead",
          "Düsseldorf",
          51.2277,
          6.7735,
          "2027-06-14T18:00:00Z",
          "https://tm.test/1",
        ),
      ]),
    );
    const result = await fetchTicketmasterEvents(51.2217, 6.7762, 65, rh);
    expect(f).toHaveBeenCalledTimes(1);
    const url = new URL(f.mock.calls[0]![0] as string);
    expect(url.searchParams.get("apikey")).toBe("test_key");
    expect(url.searchParams.get("latlong")).toBe("51.2217,6.7762");
    expect(url.searchParams.get("radius")).toBe("65");
    expect(url.searchParams.get("unit")).toBe("km");
    expect(url.searchParams.get("classificationName")).toBe("music");
    expect(url.searchParams.get("size")).toBe("200");
    expect(url.searchParams.get("sort")).toBe("date,asc");
    expect(result.map((e) => e.id)).toEqual(["tm_evt1"]);
  });

  it("throws on API error", async () => {
    process.env.TICKETMASTER_API_KEY = "test_key";
    stubFetch(() => new Response("", { status: 500 }));
    await expect(fetchTicketmasterEvents(1, 1, 65, rh)).rejects.toThrow(
      "Ticketmaster request failed: 500",
    );
  });

  it("fetches multiple pages when totalPages > 1", async () => {
    process.env.TICKETMASTER_API_KEY = "test_key";
    const pages = [
      tmEvent(
        "p1",
        "Radiohead",
        "Düsseldorf",
        51.22,
        6.77,
        "2027-06-14T18:00:00Z",
        "https://tm.test/1",
      ),
      tmEvent(
        "p2",
        "Portishead",
        "Köln",
        51.0,
        6.96,
        "2027-07-01T18:00:00Z",
        "https://tm.test/2",
      ),
    ];
    const f = stubFetch((url) =>
      tmPage([pages[Number(url.searchParams.get("page"))]], 2),
    );
    const result = await fetchTicketmasterEvents(1, 1, 65, [
      { id: "rh", name: "Radiohead" },
      { id: "ph", name: "Portishead" },
    ]);
    expect(f).toHaveBeenCalledTimes(2);
    expect(result.map((e) => e.id)).toEqual(["tm_p1", "tm_p2"]);
  });

  it("caps at 5 pages", async () => {
    process.env.TICKETMASTER_API_KEY = "test_key";
    const f = stubFetch(() => tmPage([], 10));
    await fetchTicketmasterEvents(1, 1, 65, rh);
    expect(f).toHaveBeenCalledTimes(5);
  });
});

describe("normalizeJambaseEvent", () => {
  const rh = { id: "rh", name: "Radiohead" };

  it("maps Schema.org event fields", () => {
    const raw = jbEvent(
      "jambase:event:1",
      "Radiohead",
      "Düsseldorf",
      51.22,
      6.77,
      "2027-06-14",
      "20:00:00",
      "https://eventim.de/1",
    );
    const r = normalizeJambaseEvent(raw, rh)!;
    expect(r.id).toBe("jb_jambase:event:1");
    expect(r.provider).toBe("jambase");
    expect(r.artistName).toBe("Radiohead");
    expect(r.artistId).toBe("rh");
    expect(r.venueCity).toBe("Düsseldorf");
    expect(r.ticketUrl).toBe("https://eventim.de/1");
    expect(r.eventUrl).toBe("https://www.jambase.com/show/jambase:event:1");
    expect(r.datetime).toBe("2027-06-14T20:00:00");
    expect(r.performers).toEqual(["Radiohead"]);
    expect(r.thumbUrl).toBe("https://img.test/jb-thumb.jpg");
  });

  it("defaults missing startTime to 20:00:00", () => {
    const raw = jbEvent(
      "jambase:event:2",
      "Portishead",
      "London",
      51.5,
      -0.1,
      "2027-08-01",
      null,
      null,
    );
    expect(normalizeJambaseEvent(raw, rh)!.datetime).toBe(
      "2027-08-01T20:00:00",
    );
  });

  it("returns null for missing or invalid startDate", () => {
    expect(normalizeJambaseEvent({ identifier: "x" }, rh)).toBeNull();
    expect(
      normalizeJambaseEvent({ identifier: "x", startDate: "undefined" }, rh),
    ).toBeNull();
    expect(
      normalizeJambaseEvent({ identifier: "x", startDate: "not-a-date" }, rh),
    ).toBeNull();
  });

  it("handles ISO datetime in startDate field", () => {
    const raw = jbEvent(
      "jambase:event:3",
      "TDWP",
      "Cologne",
      50.93,
      6.95,
      "2026-10-16T18:45:00",
      null,
      null,
    );
    expect(normalizeJambaseEvent(raw, rh)!.datetime).toBe(
      "2026-10-16T18:45:00",
    );
  });

  it("handles startTime without seconds (HH:MM)", () => {
    const raw = jbEvent(
      "jambase:event:4",
      "Erra",
      "Cologne",
      50.93,
      6.95,
      "2026-11-06",
      "19:30",
      null,
    );
    expect(normalizeJambaseEvent(raw, rh)!.datetime).toBe(
      "2026-11-06T19:30:00",
    );
  });

  it("has no thumbnail when neither performer nor event has an image", () => {
    const raw = jbEvent(
      "jambase:event:5",
      "Erra",
      "Cologne",
      50.93,
      6.95,
      "2026-11-06",
      null,
      null,
    );
    raw.performer[0]!.image = null;
    expect(normalizeJambaseEvent(raw, rh)!.thumbUrl).toBeNull();
  });

  it("stores missing coordinates as null", () => {
    const raw = jbEvent(
      "jambase:event:6",
      "Erra",
      "Cologne",
      0,
      0,
      "2026-11-06",
      null,
      null,
    );
    raw.location.geo = {} as { latitude: number; longitude: number };
    const r = normalizeJambaseEvent(raw, rh)!;
    expect(r.venueLat).toBeNull();
    expect(r.venueLon).toBeNull();
  });
});

describe("deduplicateEvents", () => {
  it("keeps a single event", () => {
    expect(deduplicateEvents([ev({ id: "tm1" })]).map((e) => e.id)).toEqual([
      "tm1",
    ]);
  });

  it("keeps the first (Ticketmaster) when both have ticket urls", () => {
    const tm = ev({
      id: "tm1",
      datetime: "2027-06-14T20:00:00",
      ticketUrl: "https://tm.test/1",
    });
    const jb = ev({
      id: "jb_1",
      datetime: "2027-06-14T19:00:00",
      ticketUrl: "https://eventim.de/1",
    });
    expect(deduplicateEvents([tm, jb]).map((e) => e.id)).toEqual(["tm1"]);
  });

  it("upgrades to the later event when the first lacks ticketUrl", () => {
    const tm = ev({ id: "tm1", ticketUrl: null });
    const jb = ev({ id: "jb_1", ticketUrl: "https://eventim.de/1" });
    expect(deduplicateEvents([tm, jb]).map((e) => e.id)).toEqual(["jb_1"]);
  });

  it("is case-insensitive on artist name", () => {
    const e1 = ev({ id: "tm1", artistName: "Radiohead" });
    const e2 = ev({ id: "jb_1", artistName: "RADIOHEAD", ticketUrl: null });
    expect(deduplicateEvents([e1, e2])).toHaveLength(1);
  });

  it("keeps distinct artists on the same day", () => {
    const e1 = ev({ id: "tm1", artistName: "Radiohead" });
    const e2 = ev({ id: "jb_1", artistName: "Portishead" });
    expect(deduplicateEvents([e1, e2])).toHaveLength(2);
  });
});

describe("JamBase billing period", () => {
  it("rolls on the 28th", () => {
    expect(jambaseBillingPeriod(new Date("2026-10-27T12:00:00"))).toBe(
      "2026-09-28",
    );
    expect(jambaseBillingPeriod(new Date("2026-10-28T12:00:00"))).toBe(
      "2026-10-28",
    );
    expect(jambaseBillingPeriod(new Date("2026-01-05T12:00:00"))).toBe(
      "2025-12-28",
    );
  });
});

describe("JamBase quota", () => {
  it("resets the count when the period changes", async () => {
    await GlobalModel.create({
      singleton: "global",
      jambasePeriod: "2020-01-28",
      jambaseCount: 500,
    });
    expect(await takeJambaseQuota(new Date("2026-10-28T12:00:00"))).toBe(true);
    const g = await getGlobal();
    expect(g.jambasePeriod).toBe("2026-10-28");
    expect(g.jambaseCount).toBe(1);
  });

  it("stops at 990 even under concurrency", async () => {
    const now = new Date("2026-10-28T12:00:00");
    await GlobalModel.create({
      singleton: "global",
      jambasePeriod: "2026-10-28",
      jambaseCount: 985,
    });
    const results = await Promise.all(
      Array.from({ length: 12 }, () => takeJambaseQuota(now)),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
    expect((await getGlobal()).jambaseCount).toBe(990);
  });

  it("refund never goes below zero", async () => {
    await getGlobal();
    await refundJambaseQuota();
    expect((await getGlobal()).jambaseCount).toBe(0);
    await GlobalModel.updateOne(
      { singleton: "global" },
      { $set: { jambaseCount: 3 } },
    );
    await refundJambaseQuota();
    expect((await getGlobal()).jambaseCount).toBe(2);
  });
});

describe("fetchJambaseEvents", () => {
  const jbPage = (events: unknown[], totalPages = 1) =>
    jsonResponse({ events, pagination: { totalPages } });

  async function seedQuota(count: number) {
    await GlobalModel.create({
      singleton: "global",
      jambasePeriod: jambaseBillingPeriod(),
      jambaseCount: count,
    });
  }

  it("returns empty array when JAMBASE_API_KEY not set", async () => {
    const f = stubFetch(() => jbPage([]));
    expect(
      await fetchJambaseEvents([{ id: "abc123", name: "Radiohead" }]),
    ).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it("fetches by Spotify artist ID with Bearer auth", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    const f = stubFetch(() =>
      jbPage([
        jbEvent(
          "jambase:event:1",
          "Radiohead",
          "Düsseldorf",
          51.22,
          6.77,
          "2027-06-14",
          "20:00:00",
          "https://eventim.de/1",
        ),
      ]),
    );
    const result = await fetchJambaseEvents([
      { id: "abc123", name: "Radiohead" },
    ]);
    expect(f).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = f.mock.calls[0]!;
    expect(calledUrl).toContain("api.data.jambase.com/v3/events");
    expect(calledUrl).toContain("artistId=spotify%3Aabc123");
    expect(calledUrl).not.toContain("geoLatitude");
    expect((init!.headers as Record<string, string>).Authorization).toBe(
      "Bearer jb_test_key",
    );
    expect(result).toHaveLength(1);
    expect(result[0]!.artistName).toBe("Radiohead");
    expect(result[0]!.artistId).toBe("abc123");
    expect((await getGlobal()).jambaseCount).toBe(1);
  });

  it("stops without fetching when monthly quota reached", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    await seedQuota(990);
    const f = stubFetch(() => jbPage([]));
    expect(
      await fetchJambaseEvents([{ id: "abc", name: "Radiohead" }]),
    ).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it("fetches events for multiple artists sequentially", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    const events = [
      jbEvent(
        "jambase:event:1",
        "Radiohead",
        "Düsseldorf",
        51.22,
        6.77,
        "2027-06-14",
        null,
        null,
      ),
      jbEvent(
        "jambase:event:2",
        "Portishead",
        "London",
        51.5,
        -0.1,
        "2027-07-01",
        null,
        null,
      ),
    ];
    let n = 0;
    const f = stubFetch(() => jbPage([events[n++]]));
    const result = await fetchJambaseEvents([
      { id: "a1", name: "Radiohead" },
      { id: "a2", name: "Portishead" },
    ]);
    expect(f).toHaveBeenCalledTimes(2);
    expect(result.map((e) => e.artistName)).toEqual([
      "Radiohead",
      "Portishead",
    ]);
  });

  it("aborts all requests and refunds quota on 401", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    await seedQuota(5);
    const f = stubFetch(() => new Response("", { status: 401 }));
    const result = await fetchJambaseEvents([
      { id: "a1", name: "Radiohead" },
      { id: "a2", name: "Portishead" },
    ]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(result).toEqual([]);
    expect((await getGlobal()).jambaseCount).toBe(5);
  });

  it("stops on 429", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    const f = stubFetch(() => new Response("", { status: 429 }));
    await fetchJambaseEvents([
      { id: "a1", name: "Radiohead" },
      { id: "a2", name: "Portishead" },
    ]);
    expect(f).toHaveBeenCalledTimes(1);
    expect((await getGlobal()).jambaseCount).toBe(1);
  });

  it("skips failed artist and continues with remaining", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    let n = 0;
    stubFetch(() =>
      n++ === 0
        ? new Response("", { status: 404 })
        : jbPage([
            jbEvent(
              "jambase:event:2",
              "Portishead",
              "London",
              51.5,
              -0.1,
              "2027-07-01",
              null,
              null,
            ),
          ]),
    );
    const result = await fetchJambaseEvents([
      { id: "a1", name: "Radiohead" },
      { id: "a2", name: "Portishead" },
    ]);
    expect(result.map((e) => e.artistName)).toEqual(["Portishead"]);
  });

  it("caps at 5 pages per artist", async () => {
    process.env.JAMBASE_API_KEY = "jb_test_key";
    let n = 0;
    const f = stubFetch(() =>
      jbPage(
        [
          jbEvent(
            `jambase:event:p${n++}`,
            "Artist",
            "City",
            0,
            0,
            "2027-01-01",
            null,
            null,
          ),
        ],
        10,
      ),
    );
    await fetchJambaseEvents([{ id: "abc", name: "Artist" }]);
    expect(f).toHaveBeenCalledTimes(5);
  });
});

describe("normalizeEventimEvent", () => {
  const beartooth = { id: "bt", name: "Beartooth" };
  const product = () =>
    eventimProduct("ev123", "Beartooth", ["Beartooth"]) as Record<string, any>;

  it("maps fields to TlEvent", () => {
    const r = normalizeEventimEvent(product(), beartooth)!;
    expect(r).toMatchObject({
      id: "ev_ev123_beartooth",
      provider: "eventim",
      artistId: "bt",
      artistName: "Beartooth",
      performers: ["Beartooth"],
      venueName: "Test Venue",
      venueCity: "Düsseldorf",
      venueLat: 51.2277,
      venueLon: 6.7735,
      datetime: "2026-11-01T20:00:00",
      eventUrl: "https://www.eventim.de/event/ev123/",
      ticketUrl: "https://www.eventim.de/event/ev123/",
      thumbUrl: "https://cdn.eventim.de/ev123.jpg",
    });
  });

  it("uses product.imageUrl as thumbUrl", () => {
    expect(normalizeEventimEvent(product(), beartooth)!.thumbUrl).toBe(
      "https://cdn.eventim.de/ev123.jpg",
    );
  });

  it("stores missing geo as null, not 0", () => {
    const r = normalizeEventimEvent(
      eventimProduct("1", "Beartooth", ["Beartooth"], { geo: {} }),
      beartooth,
    )!;
    expect(r.venueLat).toBeNull();
    expect(r.venueLon).toBeNull();
  });

  it("accepts lat/lng field names", () => {
    const r = normalizeEventimEvent(
      eventimProduct("1", "Beartooth", ["Beartooth"], {
        geo: { lat: 50, lng: 7 },
      }),
      beartooth,
    )!;
    expect([r.venueLat, r.venueLon]).toEqual([50, 7]);
  });

  it("keeps the ASCII name in ids, so stored alerts still match", () => {
    expect(normalizeEventimEvent(product(), beartooth)!.id).toBe(
      "ev_ev123_beartooth",
    );
  });

  it("uses the Spotify id when the name has no ASCII letters", () => {
    const a = normalizeEventimEvent(product(), {
      id: "sp1",
      name: "ヨルシカ",
    })!;
    const b = normalizeEventimEvent(product(), { id: "sp2", name: "кино" })!;
    expect(a.id).toBe("ev_ev123_sp1");
    expect(b.id).toBe("ev_ev123_sp2");
  });

  it("returns null without a valid startDate", () => {
    const p = product();
    p.typeAttributes.liveEntertainment.startDate = "nope";
    expect(normalizeEventimEvent(p, beartooth)).toBeNull();
  });
});

describe("fetchEventimEvents", () => {
  it("keeps a matinee and an evening show on the same day", async () => {
    const show = (id: string, start: string) => {
      const p = eventimProduct(id, "Korn", ["Korn"]) as Record<string, any>;
      p.typeAttributes.liveEntertainment.startDate = start;
      return p;
    };
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          show("1", "2026-11-01T15:00:00"),
          show("2", "2026-11-01T20:00:00"),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([{ id: "k", name: "Korn" }]);
    expect(events.map((e) => e.datetime).sort()).toEqual([
      "2026-11-01T15:00:00",
      "2026-11-01T20:00:00",
    ]);
  });

  it("sends each request with a timeout signal", async () => {
    const f = stubFetch(() => jsonResponse({ totalPages: 1, products: [] }));
    await fetchEventimEvents([{ id: "k", name: "Korn" }]);
    expect(f.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps relevance ordering so fuzzy matches do not bury the artist", async () => {
    const p = eventimProduct("123", "Allt - European Tour 2026", [
      "Allt",
    ]) as Record<string, any>;
    p.typeAttributes.liveEntertainment.startDate = "2026-11-26T19:30:00+01:00";
    p.typeAttributes.liveEntertainment.location = {
      name: "Essigfabrik",
      city: "Köln",
      geoLocation: { latitude: 50.93, longitude: 6.99 },
    };
    const f = stubFetch(() => jsonResponse({ totalPages: 1, products: [p] }));
    const { events } = await fetchEventimEvents([{ id: "allt", name: "Allt" }]);
    const url = new URL(f.mock.calls[0]![0] as string);
    expect(url.searchParams.get("search_term")).toBe("Allt");
    expect(url.searchParams.get("sort")).toBeNull();
    expect(events).toHaveLength(1);
    expect(events[0]!.venueCity).toBe("Köln");
  });

  it("prefers the plain show over a seating-zone product on the same date", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("9", "Loge / Premiumbereich - koRn - EURO TOUR 2026", [
            "Korn",
          ]),
          eventimProduct("8", "koRn - EURO TOUR 2026", ["Korn"]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([{ id: "k", name: "Korn" }]);
    expect(events.map((e) => e.eventName)).toEqual(["koRn - EURO TOUR 2026"]);
  });

  it("prefers the concert over a Parkticket add-on on the same date", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("9", "Parkticket - I Prevail", ["I Prevail"]),
          eventimProduct("8", "I Prevail - The Violent Nature Tour", [
            "I Prevail",
            "Polaris",
          ]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "ip", name: "I Prevail" },
    ]);
    expect(events.map((e) => e.eventName)).toEqual([
      "I Prevail - The Violent Nature Tour",
    ]);
  });

  it("ignores a name match when the product lists performers without the artist", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct(
            "1",
            "Haddaway & Friends - Dr. Alban, LayZee Ex of Mr. President & Eric Martin",
            [
              "Haddaway",
              "Eric Martin",
              "Dr. Alban",
              "LayZee fka Mr. President ",
            ],
            { date: "2026-11-17" },
          ),
          eventimProduct("2", "President", ["President"]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "pr", name: "President" },
    ]);
    expect(events.map((e) => e.eventName)).toEqual(["President"]);
  });

  it("still matches by name when the product lists no performers", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [eventimProduct("1", "Beartooth - Live 2026", [])],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "bt", name: "Beartooth" },
    ]);
    expect(events).toHaveLength(1);
  });

  it("skips '{artist} presents …' shows where the artist is only the presenter", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct(
            "1",
            "VOILÀ - presents MOONBLOOM: Where Music Meets Magic",
            ["VOILÀ"],
          ),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([{ id: "v", name: "Voilà" }]);
    expect(events).toEqual([]);
  });

  it("prefers the concert over an early-entry package on the same date", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "Early Entry & Merchandise Package - President", [
            "President",
          ]),
          eventimProduct("2", "President Live", ["President"]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "pr", name: "President" },
    ]);
    expect(events.map((e) => e.eventName)).toEqual(["President Live"]);
  });

  it("drops add-on products even when no concert product matched that date", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "Meet & Greet VIP Package - Catch Your Breath", [
            "Catch Your Breath",
          ]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "cyb", name: "Catch Your Breath" },
    ]);
    expect(events).toEqual([]);
  });

  it("matches attractions ignoring case, accents and stray whitespace", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "Sigur Ros - World Tour", ["SIGUR ROS "], {
            date: "2026-11-01",
          }),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "sr", name: "Sigur Rós" },
    ]);
    expect(events).toHaveLength(1);
  });

  it("accepts a product that starts with the artist name even if the attraction is spelled differently", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "Beartooth - Live 2026", ["Bear Tooth"]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "bt", name: "Beartooth" },
    ]);
    expect(events).toHaveLength(1);
  });

  it("reports an artist as searched only when Eventim returned products", async () => {
    stubFetch((url) =>
      jsonResponse({
        totalPages: 1,
        products:
          url.searchParams.get("search_term") === "Voilà"
            ? [eventimProduct("1", "VOILÀ - presents MOONBLOOM", ["VOILÀ"])]
            : [],
      }),
    );
    const { searched } = await fetchEventimEvents([
      { id: "v", name: "Voilà" },
      { id: "x", name: "Nobody" },
    ]);
    expect(searched).toEqual(["v"]);
  });

  it("skips tribute acts and '{artist} by {band}' shows", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "Linkin Park", ["Linkin Park"]),
          eventimProduct("2", "Linkin Park Tribute Night", ["Some Band"]),
          eventimProduct("3", "Linkin Park by Living Theory", [
            "Living Theory",
          ]),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([
      { id: "lp", name: "Linkin Park" },
    ]);
    expect(events.map((e) => e.id)).toEqual(["ev_1_linkinpark"]);
    expect(events[0]!.artistId).toBe("lp");
    expect(events[0]!.provider).toBe("eventim");
  });

  it("does not match a name inside another word", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [eventimProduct("1", "Allie X Live", ["Allie X"])],
      }),
    );
    const { events } = await fetchEventimEvents([{ id: "a", name: "All" }]);
    expect(events).toEqual([]);
  });

  it("sets hadError on 429 and stops", async () => {
    const f = stubFetch(() => new Response("", { status: 429 }));
    const r = await fetchEventimEvents([
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ]);
    expect(r.hadError).toBe(true);
    expect(r.failed.map((a) => a.id)).toEqual(["a", "b"]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("sets hadError on other failures and continues with the next artist", async () => {
    let n = 0;
    stubFetch(() =>
      n++ === 0
        ? new Response("", { status: 500 })
        : jsonResponse({
            totalPages: 1,
            products: [eventimProduct("9", "B", ["B"])],
          }),
    );
    const r = await fetchEventimEvents([
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ]);
    expect(r.hadError).toBe(true);
    expect(r.events.map((e) => e.artistId)).toEqual(["b"]);
    expect(r.failed.map((a) => a.id)).toEqual(["a"]);
  });

  it("does not geo-filter (radius is per user)", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "A", ["A"], {
            geo: { latitude: 40.7, longitude: -74 },
          }),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([{ id: "a", name: "A" }]);
    expect(events).toHaveLength(1);
  });

  it("keeps the clean-named product per date", async () => {
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("1", "Parkticket - A", ["A"]),
          eventimProduct("2", "A", ["A"]),
          eventimProduct("3", "A", ["A"], { date: "2026-12-01" }),
        ],
      }),
    );
    const { events } = await fetchEventimEvents([{ id: "a", name: "A" }]);
    expect(events.map((e) => e.id)).toEqual(["ev_2_a", "ev_3_a"]);
  });
});
