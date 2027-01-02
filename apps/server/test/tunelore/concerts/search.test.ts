import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearSearchCache,
  resolveSnapshot,
  searchConcerts,
} from "../../../src/tunelore/concerts/search";
import { fromEventimProduct } from "../../../src/tunelore/concerts/snapshot";
import { trackConcert } from "../../../src/tunelore/concerts/store";
import { fetchEventimProducts } from "../../../src/tunelore/events/eventim";
import { EventModel } from "../../../src/tunelore/models";
import { updateSettings } from "../../../src/tunelore/settings";
import {
  eventFixture,
  eventimProduct,
  jsonResponse,
  stubFetch,
  useMemoryMongo,
} from "../helpers";
import { fixture } from "./fixtures";

useMemoryMongo();

const TZ = "Europe/Berlin";
const NOW = new Date("2026-11-01T12:00:00Z");
// Düsseldorf; the default eventimProduct geo
const HOME = { lat: 51.2277, lon: 6.7735, radiusKm: 50 };
const FAR = { latitude: 52.52, longitude: 13.405 }; // Berlin

function eventimPage(products: unknown[]) {
  return jsonResponse({ products, totalPages: 1 });
}

/** Answers Eventim with `products`, setlist.fm with the Rammstein fixtures. */
function providers(products: unknown[]) {
  return stubFetch((url) => {
    if (url.hostname === "public-api.eventim.com") return eventimPage(products);
    if (url.pathname.endsWith("/search/artists")) {
      return jsonResponse(fixture("setlistfm_artists_rammstein.json"));
    }
    if (url.searchParams.get("venueId")) {
      return jsonResponse(fixture("setlistfm_event_gelsenkirchen.json"));
    }
    return jsonResponse(fixture("setlistfm_setlists_rammstein.json"));
  });
}

let user: Types.ObjectId;

beforeEach(async () => {
  clearSearchCache();
  vi.stubEnv("SETLISTFM_API_KEY", "k");
  user = new Types.ObjectId();
  await updateSettings(user, {
    events: { lat: HOME.lat, lon: HOME.lon, radiusKm: HOME.radiusKm },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("fetchEventimProducts", () => {
  it("asks for concerts with the search term and page", async () => {
    const f = stubFetch(() =>
      jsonResponse({ products: [{ productId: "1" }], totalPages: 3 }),
    );
    const r = await fetchEventimProducts("Rammstein", 2);
    const url = new URL(f.mock.calls[0]![0] as string);
    expect(url.searchParams.get("search_term")).toBe("Rammstein");
    expect(url.searchParams.get("categories")).toBe("Konzerte");
    expect(url.searchParams.get("page")).toBe("2");
    expect(r).toEqual({ products: [{ productId: "1" }], totalPages: 3 });
  });
});

describe("searchConcerts", () => {
  it("drops Eventim add-on and tribute products", async () => {
    providers([
      eventimProduct("1", "Rock am Ring 2027", ["Rock am Ring"]),
      eventimProduct("2", "Rock am Ring Camping", ["Rock am Ring"]),
      eventimProduct("3", "Rock am Ring Tribute Show", []),
    ]);
    const r = await searchConcerts(
      user,
      { query: "Rock am Ring", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits.map((h) => h.snapshot.key)).toEqual(["eventim:1"]);
  });

  it("keeps one product per show, preferring the plain one", async () => {
    providers([
      eventimProduct("1", "Parkticket - KoRn", ["KoRn"], {
        date: "2026-11-14",
      }),
      eventimProduct("2", "KoRn", ["KoRn"], { date: "2026-11-14" }),
    ]);
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits.map((h) => h.snapshot.key)).toEqual(["eventim:2"]);
  });

  it("prefers the product named after the query over a side event", async () => {
    // Real Eventim order for "Vainstream" (2026-11-28): a skate contest that
    // lists the festival as its only performer shares date and city with it
    const days = (date: string, endDate?: string) => {
      const p = eventimProduct("x", "x", [], { date });
      const live = (p.typeAttributes as any).liveEntertainment;
      if (endDate) live.endDate = `${endDate}T12:00:00+02:00`;
      return live;
    };
    const product = (
      id: string,
      name: string,
      performers: string[],
      date: string,
      endDate?: string,
    ) => ({
      ...eventimProduct(id, name, performers),
      typeAttributes: { liveEntertainment: days(date, endDate) },
    });
    const lineup = ["Vainstream", "Stomper 98", "Paledusk"];
    providers([
      product(
        "1",
        "26. Münster Monster Mastership Vert Legends",
        ["Vainstream"],
        "2027-06-25",
        "2027-06-26",
      ),
      product(
        "2",
        "VAINSTREAM 2027 - Tagesticket Freitag",
        lineup,
        "2027-06-25",
      ),
      product(
        "3",
        "VAINSTREAM 2027 - Weekendticket",
        lineup,
        "2027-06-25",
        "2027-06-26",
      ),
      product(
        "4",
        "VAINSTREAM 2027 - Tagesticket Samstag",
        lineup,
        "2027-06-26",
      ),
    ]);
    const r = await searchConcerts(
      user,
      { query: "Vainstream", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits.map((h) => h.snapshot.key)).toEqual([
      "eventim:3",
      "eventim:4",
    ]);
  });

  it("filters by radius but keeps hits without coordinates", async () => {
    const noGeo = eventimProduct("3", "KoRn", ["KoRn"], {
      date: "2026-12-03",
    }) as any;
    delete noGeo.typeAttributes.liveEntertainment.location.geoLocation;
    providers([
      eventimProduct("1", "KoRn", ["KoRn"], { date: "2026-12-01" }),
      eventimProduct("2", "KoRn", ["KoRn"], { date: "2026-12-02", geo: FAR }),
      noGeo,
    ]);
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits.map((h) => h.snapshot.key)).toEqual([
      "eventim:1",
      "eventim:3",
    ]);
    expect(r.upcoming.hidden).toBe(1);
    expect(r.area).toEqual(HOME);
  });

  it("nearby=false ignores the area", async () => {
    providers([
      eventimProduct("2", "KoRn", ["KoRn"], { date: "2026-12-02", geo: FAR }),
    ]);
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: false, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits).toHaveLength(1);
    expect(r.area).toBeNull();
  });

  it("groups past setlists by venue and date", async () => {
    providers([]);
    const r = await searchConcerts(
      user,
      { query: "Rammstein", nearby: false, page: 1 },
      NOW,
      TZ,
    );
    expect(r.pastEnabled).toBe(true);
    const keys = r.past.hits.map((h) => h.snapshot.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(keys).size).toBe(keys.length);
    expect(
      keys.every((k) => /^setlistfm:[^_]+_\d{4}-\d{2}-\d{2}$/.test(k)),
    ).toBe(true);
  });

  it("only=past asks setlist.fm with page and year, not Eventim", async () => {
    const f = providers([eventimProduct("1", "Rammstein", ["Rammstein"])]);
    const r = await searchConcerts(
      user,
      { query: "Rammstein", year: 2019, nearby: false, page: 3, only: "past" },
      NOW,
      TZ,
    );
    const urls = f.mock.calls.map((c) => new URL(c[0] as string));
    expect(urls.some((u) => u.hostname === "public-api.eventim.com")).toBe(
      false,
    );
    const setlists = urls.find((u) => u.pathname.endsWith("/search/setlists"));
    expect(setlists?.searchParams.get("p")).toBe("3");
    expect(setlists?.searchParams.get("year")).toBe("2019");
    expect(r.upcoming.hits).toEqual([]);
    expect(r.past.page).toBe(3);
  });

  it("only=upcoming does not ask setlist.fm", async () => {
    const f = providers([eventimProduct("1", "Rammstein", ["Rammstein"])]);
    const r = await searchConcerts(
      user,
      { query: "Rammstein", nearby: false, page: 1, only: "upcoming" },
      NOW,
      TZ,
    );
    const urls = f.mock.calls.map((c) => new URL(c[0] as string));
    expect(urls.every((u) => u.hostname === "public-api.eventim.com")).toBe(
      true,
    );
    expect(r.upcoming.hits).toHaveLength(1);
    expect(r.past.hits).toEqual([]);
  });

  it("a typed city replaces the area for past shows", async () => {
    const f = providers([]);
    await searchConcerts(
      user,
      { query: "Rammstein", city: "Gelsenkirchen", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    const sfm = f.mock.calls
      .map((c) => new URL(c[0] as string))
      .filter((u) => u.pathname.endsWith("/search/setlists"));
    expect(sfm).toHaveLength(1);
    expect(sfm[0]!.searchParams.get("cityName")).toBe("Gelsenkirchen");
  });

  it("past is disabled without a setlist.fm key", async () => {
    vi.stubEnv("SETLISTFM_API_KEY", "");
    const f = providers([]);
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.pastEnabled).toBe(false);
    expect(
      f.mock.calls.every(
        (c) => new URL(c[0] as string).hostname !== "api.setlist.fm",
      ),
    ).toBe(true);
  });

  it("a failing provider becomes a section error", async () => {
    stubFetch((url) =>
      url.hostname === "api.setlist.fm"
        ? new Response("", { status: 503 })
        : eventimPage([eventimProduct("1", "KoRn", ["KoRn"])]),
    );
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits).toHaveLength(1);
    expect(r.past.error).toMatch(/setlist\.fm/);
  });

  it("marks hits tracked under the same key or the same date and city", async () => {
    const p = eventimProduct("1", "KoRn", ["KoRn"], { date: "2026-12-01" });
    providers([
      p,
      eventimProduct("2", "KoRn", ["KoRn"], { date: "2026-12-05" }),
    ]);
    await trackConcert(
      user,
      {
        ...fromEventimProduct(p)!,
        key: "setlistfm:x_2026-12-01",
        source: "setlistfm",
      },
      NOW,
      TZ,
    );
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits.map((h) => h.tracked)).toEqual([true, false]);
  });

  it("a show at another venue in the city that day is not tracked", async () => {
    const p = eventimProduct("1", "KoRn", ["KoRn"], { date: "2026-12-01" });
    providers([p]);
    await trackConcert(
      user,
      {
        ...fromEventimProduct(p)!,
        key: "setlistfm:x_2026-12-01",
        source: "setlistfm",
        venueName: "Some Other Club",
      },
      NOW,
      TZ,
    );
    const r = await searchConcerts(
      user,
      { query: "KoRn", nearby: true, page: 1 },
      NOW,
      TZ,
    );
    expect(r.upcoming.hits.map((h) => h.tracked)).toEqual([false]);
  });
});

describe("resolveSnapshot", () => {
  it("returns an Eventim show seen in a search", async () => {
    providers([eventimProduct("1", "KoRn", ["KoRn"])]);
    await searchConcerts(
      user,
      { query: "KoRn", nearby: false, page: 1 },
      NOW,
      TZ,
    );
    expect((await resolveSnapshot("eventim:1"))?.title).toBe("KoRn");
  });

  it("falls back to a discovered event", async () => {
    await EventModel.create(
      eventFixture("ev_77_korn", {
        provider: "eventim",
        eventName: "KoRn Live",
      }),
    );
    expect((await resolveSnapshot("eventim:77"))?.title).toBe("KoRn Live");
  });

  it("loads the full setlist.fm bill of a venue and date", async () => {
    providers([]);
    const s = await resolveSnapshot("setlistfm:4bd78fbe_2024-07-31");
    expect(s?.artists.map((a) => a.name)).toEqual(["Rammstein", "ABÉLARD"]);
  });

  it("returns null for an unknown event", async () => {
    stubFetch(() => jsonResponse({}, 404));
    expect(await resolveSnapshot("eventim:404")).toBeNull();
    expect(await resolveSnapshot("setlistfm:v_2024-01-01")).toBeNull();
    expect(await resolveSnapshot("bogus")).toBeNull();
  });
});
