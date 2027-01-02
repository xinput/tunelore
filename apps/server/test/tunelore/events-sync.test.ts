import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "../../src/tools/logger";
import {
  feedEvents,
  isDue,
  runEventSync,
  syncUserEvents,
} from "../../src/tunelore/events/sync";
import {
  AlertModel,
  EventModel,
  WatchlistModel,
  type TlEvent,
  type TlSettings,
} from "../../src/tunelore/models";
import {
  getSettings,
  setBaseline,
  setEventsSyncedAt,
  updateSettings,
} from "../../src/tunelore/settings";
import {
  eventimProduct,
  jsonResponse,
  makeUser,
  stubFetch,
  useMemoryMongo,
} from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

const NOW = new Date("2026-10-01T12:00:00Z");
const DUS = { lat: 51.2277, lon: 6.7735 };
const NEAR = { latitude: 51.23, longitude: 6.78 };

beforeEach(() => {
  delete process.env.TICKETMASTER_API_KEY;
  delete process.env.JAMBASE_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TICKETMASTER_API_KEY;
  delete process.env.JAMBASE_API_KEY;
});

async function userWithWatchlist(
  names: Record<string, string> = { a: "Artist A" },
  fallbackProviders = false,
) {
  const u = await makeUser();
  await updateSettings(u._id, {
    events: { ...DUS, radiusKm: 50, fallbackProviders },
  });
  await WatchlistModel.create({
    userId: u._id,
    followedIds: Object.keys(names),
    playedIds: [],
    names,
    followScopeMissing: false,
    updatedAt: NOW,
  });
  return u;
}

function tmResponse() {
  return jsonResponse({
    page: { totalPages: 1 },
    _embedded: {
      events: [
        {
          id: "t1",
          name: "Artist A Live",
          url: "https://tm.test/1",
          dates: { start: { dateTime: "2026-11-03T19:00:00" } },
          _embedded: {
            attractions: [{ name: "Artist A", images: [] }],
            venues: [
              {
                name: "TM Venue",
                city: { name: "Düsseldorf" },
                location: { latitude: "51.23", longitude: "6.78" },
              },
            ],
          },
        },
      ],
    },
  });
}

describe("isDue", () => {
  it("runs on the fixed slots (12h: 06:00 and 18:00 local)", () => {
    // Local-time dates, so the test passes in any TZ.
    const s = {
      events: { intervalHours: 12, lastSyncAt: new Date(2026, 9, 1, 6, 30) },
    } as TlSettings;
    expect(isDue(s, new Date(2026, 9, 1, 17, 30))).toBe(false);
    expect(isDue(s, new Date(2026, 9, 1, 18, 30))).toBe(true);
  });

  it("is due when never synced", () => {
    const s = { events: { intervalHours: 12, lastSyncAt: null } } as TlSettings;
    expect(isDue(s, NOW)).toBe(true);
  });
});

describe("syncUserEvents", () => {
  it("radius filter keeps events inside and drops events outside", async () => {
    const u = await userWithWatchlist();
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("near", "Artist A", ["Artist A"], {
            date: "2026-11-01",
            geo: NEAR,
          }),
          eventimProduct("far", "Artist A", ["Artist A"], {
            date: "2026-11-02",
            geo: { latitude: 48.14, longitude: 11.58 },
          }),
        ],
      }),
    );
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(await AlertModel.find({ userId: u._id }).distinct("itemId")).toEqual(
      ["ev_near_artista"],
    );
    expect(await EventModel.countDocuments()).toBe(2);
    expect((await getSettings(u._id)).events.lastSyncAt).toEqual(NOW);
  });

  it("never alerts events without venue coordinates", async () => {
    const u = await userWithWatchlist();
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("nogeo", "Artist A", ["Artist A"], {
            date: "2026-11-01",
            geo: {},
          }),
        ],
      }),
    );
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(await AlertModel.countDocuments()).toBe(0);
  });

  it("does not alert past events", async () => {
    const u = await userWithWatchlist();
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("old", "Artist A", ["Artist A"], {
            date: "2026-09-30",
            geo: NEAR,
          }),
        ],
      }),
    );
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(await AlertModel.countDocuments()).toBe(0);
  });

  it("skips a user without location", async () => {
    const u = await makeUser();
    await WatchlistModel.create({
      userId: u._id,
      followedIds: ["a"],
      playedIds: [],
      names: { a: "A" },
      followScopeMissing: false,
      updatedAt: NOW,
    });
    const f = stubFetch(() => jsonResponse({}));
    vi.mocked(logger.info).mockClear();
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(f).not.toHaveBeenCalled();
    expect((await getSettings(u._id)).events.lastSyncAt).toBeNull();
    expect(logger.debug).toHaveBeenCalledWith(
      expect.stringContaining("has no location"),
    );
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("skips a user without a watchlist", async () => {
    const u = await makeUser();
    await updateSettings(u._id, { events: DUS });
    const f = stubFetch(() => jsonResponse({}));
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(f).not.toHaveBeenCalled();
  });

  describe("fallback providers", () => {
    const route = (eventimOk: boolean) =>
      stubFetch((url) => {
        if (url.hostname === "public-api.eventim.com") {
          return eventimOk
            ? jsonResponse({ totalPages: 1, products: [] })
            : jsonResponse({}, 500);
        }
        if (url.hostname === "app.ticketmaster.com") return tmResponse();
        return jsonResponse({ events: [], pagination: { totalPages: 1 } });
      });
    const hosts = (f: ReturnType<typeof stubFetch>) =>
      f.mock.calls.map((c) => new URL(String(c[0])).hostname);

    it("uses Ticketmaster when Eventim fails and the switch is on", async () => {
      process.env.TICKETMASTER_API_KEY = "tm_key";
      const u = await userWithWatchlist({ a: "Artist A" }, true);
      const f = route(false);
      const notifier = vi.fn();
      await syncUserEvents(u._id, { notifier, now: () => NOW });
      expect(hosts(f)).toContain("app.ticketmaster.com");
      expect(await EventModel.find().distinct("id")).toEqual(["tm_t1"]);
      expect(await AlertModel.find().distinct("itemId")).toEqual(["tm_t1"]);
    });

    it("uses JamBase when Eventim fails, switch on, no Ticketmaster key", async () => {
      process.env.JAMBASE_API_KEY = "jb_key";
      const u = await userWithWatchlist({ a: "Artist A" }, true);
      const f = route(false);
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect(hosts(f)).toContain("api.data.jambase.com");
      expect(hosts(f)).not.toContain("app.ticketmaster.com");
    });

    it("asks JamBase only for the artists Eventim failed on", async () => {
      process.env.JAMBASE_API_KEY = "jb_key";
      const u = await userWithWatchlist({ a: "Artist A", b: "Artist B" }, true);
      const f = stubFetch((url) => {
        if (url.hostname !== "public-api.eventim.com")
          return jsonResponse({ events: [], pagination: { totalPages: 1 } });
        return url.searchParams.get("search_term") === "Artist A"
          ? jsonResponse({ totalPages: 1, products: [] })
          : jsonResponse({}, 500);
      });
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect(
        f.mock.calls
          .map((c) => new URL(String(c[0])).searchParams.get("artistId"))
          .filter(Boolean),
      ).toEqual(["spotify:b"]);
    });

    it("skips fallbacks when Eventim succeeds", async () => {
      process.env.TICKETMASTER_API_KEY = "tm_key";
      process.env.JAMBASE_API_KEY = "jb_key";
      const u = await userWithWatchlist({ a: "Artist A" }, true);
      const f = route(true);
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect(hosts(f)).toEqual(["public-api.eventim.com"]);
    });

    it("skips fallbacks when the switch is off even if Eventim fails", async () => {
      process.env.TICKETMASTER_API_KEY = "tm_key";
      process.env.JAMBASE_API_KEY = "jb_key";
      const u = await userWithWatchlist({ a: "Artist A" }, false);
      const f = route(false);
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect(hosts(f)).toEqual(["public-api.eventim.com"]);
    });

    it("logs a rejected fallback provider and keeps the other", async () => {
      process.env.TICKETMASTER_API_KEY = "tm_key";
      process.env.JAMBASE_API_KEY = "jb_key";
      const u = await userWithWatchlist({ a: "Artist A" }, true);
      await setBaseline(u._id, "event", new Date("2026-09-01T00:00:00Z"));
      stubFetch((url) => {
        if (url.hostname === "public-api.eventim.com")
          return jsonResponse({}, 500);
        if (url.hostname === "app.ticketmaster.com")
          return jsonResponse({}, 500);
        return jsonResponse({ events: [], pagination: { totalPages: 1 } });
      });
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect((await getSettings(u._id)).events.lastSyncAt).toEqual(NOW);
    });
  });

  describe("failed first sync", () => {
    const e1 = eventimProduct("e1", "Artist A", ["Artist A"], {
      date: "2026-11-01",
      geo: NEAR,
    });

    it("does not burn the baseline when Eventim fails", async () => {
      const u = await userWithWatchlist();
      let ok = false;
      stubFetch(() =>
        ok
          ? jsonResponse({ totalPages: 1, products: [e1] })
          : jsonResponse({}, 500),
      );
      const notifier = vi.fn();
      await syncUserEvents(u._id, { notifier, now: () => NOW });
      const s = await getSettings(u._id);
      expect(s.baselineAt.events).toBeNull();
      expect(s.events.lastSyncAt).toBeNull();
      expect(await AlertModel.countDocuments()).toBe(0);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining("baseline"),
      );

      ok = true;
      await syncUserEvents(u._id, { notifier, now: () => NOW });
      expect(notifier).not.toHaveBeenCalled();
      expect(await AlertModel.find().distinct("status")).toEqual(["baseline"]);
      expect((await getSettings(u._id)).events.lastSyncAt).toEqual(NOW);
    });

    it("baselines a partial result when some artists fail", async () => {
      const u = await userWithWatchlist({ a: "Artist A", b: "Artist B" });
      stubFetch((url) =>
        url.searchParams.get("search_term") === "Artist A"
          ? jsonResponse({ totalPages: 1, products: [e1] })
          : jsonResponse({}, 429),
      );
      const notifier = vi.fn();
      await syncUserEvents(u._id, { notifier, now: () => NOW });
      expect(await EventModel.find().distinct("id")).toEqual(["ev_e1_artista"]);
      expect(await AlertModel.find().distinct("status")).toEqual(["baseline"]);
      const s = await getSettings(u._id);
      expect(s.baselineAt.events).toEqual(NOW);
      expect(s.events.lastSyncAt).toEqual(NOW);
      expect(notifier).not.toHaveBeenCalled();
    });

    it("baselines on fallback events when Eventim fails", async () => {
      process.env.TICKETMASTER_API_KEY = "tm_key";
      const u = await userWithWatchlist({ a: "Artist A" }, true);
      stubFetch((url) => {
        if (url.hostname === "public-api.eventim.com")
          return jsonResponse({}, 500);
        if (url.hostname === "app.ticketmaster.com") return tmResponse();
        return jsonResponse({ events: [], pagination: { totalPages: 1 } });
      });
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect((await getSettings(u._id)).baselineAt.events).toEqual(NOW);
      expect((await getSettings(u._id)).events.lastSyncAt).toEqual(NOW);
    });

    it("still delivers when Eventim fails after the baseline exists", async () => {
      const u = await userWithWatchlist();
      await setBaseline(u._id, "event", new Date("2026-09-01T00:00:00Z"));
      stubFetch(() => jsonResponse({}, 500));
      await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
      expect((await getSettings(u._id)).events.lastSyncAt).toEqual(NOW);
    });
  });

  it("second sync notifies only events not seen before", async () => {
    const u = await userWithWatchlist();
    let products = [
      eventimProduct("e1", "Artist A", ["Artist A"], {
        date: "2026-11-01",
        geo: NEAR,
      }),
    ];
    stubFetch(() => jsonResponse({ totalPages: 1, products }));
    const notifier = vi.fn();
    await syncUserEvents(u._id, { notifier, now: () => NOW });
    products = [
      ...products,
      eventimProduct("e2", "Artist A", ["Artist A"], {
        date: "2026-11-05",
        geo: NEAR,
      }),
    ];
    await syncUserEvents(u._id, { notifier, now: () => NOW });
    expect(notifier).toHaveBeenCalledTimes(1);
    expect(notifier.mock.calls[0]![2].map((e: TlEvent) => e.id)).toEqual([
      "ev_e2_artista",
    ]);
  });
});

describe("syncUserEvents — stale Eventim rows", () => {
  const stale = (id: string): TlEvent =>
    ({
      id,
      provider: "eventim",
      artistName: "Artist A",
      artistId: "a",
      eventName: "Somebody Else feat. Artist A",
      performers: ["Somebody Else"],
      venueName: "Hall",
      venueCity: "Düsseldorf",
      venueLat: NEAR.latitude,
      venueLon: NEAR.longitude,
      datetime: "2026-11-20T20:00:00",
      ticketUrl: null,
      eventUrl: null,
      thumbUrl: null,
    }) as TlEvent;

  it("removes upcoming Eventim rows for an artist that the new search no longer returns", async () => {
    const u = await userWithWatchlist();
    await EventModel.create(stale("ev_old_artista"));
    stubFetch(() =>
      jsonResponse({
        totalPages: 1,
        products: [
          eventimProduct("new", "Artist A", ["Artist A"], { geo: NEAR }),
        ],
      }),
    );
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(await EventModel.find().distinct("id")).toEqual(["ev_new_artista"]);
  });

  it("keeps stored rows when the Eventim search failed", async () => {
    const u = await userWithWatchlist();
    await EventModel.create(stale("ev_old_artista"));
    stubFetch(() => new Response("", { status: 500 }));
    await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
    expect(await EventModel.find().distinct("id")).toEqual(["ev_old_artista"]);
  });
});

describe("runEventSync", () => {
  it("syncs only due users and continues after a failing user", async () => {
    const bad = await userWithWatchlist();
    const due = await userWithWatchlist();
    const fresh = await userWithWatchlist();
    await setEventsSyncedAt(fresh._id, new Date("2026-10-01T11:00:00Z"));

    const f = stubFetch(() => jsonResponse({ totalPages: 1, products: [] }));
    const notifier = vi.fn();
    // First user (bad) is processed first: make its watchlist lookup throw.
    const spy = vi
      .spyOn(WatchlistModel, "findOne")
      .mockImplementationOnce((() => {
        throw new Error("boom");
      }) as never);
    await runEventSync({ notifier, now: () => NOW });
    spy.mockRestore();

    expect(logger.error).toHaveBeenCalled();
    expect((await getSettings(due._id)).events.lastSyncAt).toEqual(NOW);
    expect((await getSettings(fresh._id)).events.lastSyncAt).toEqual(
      new Date("2026-10-01T11:00:00Z"),
    );
    expect((await getSettings(bad._id)).events.lastSyncAt).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("feedEvents", () => {
  it("returns watched, in-radius, upcoming events only", async () => {
    const u = await userWithWatchlist();
    const base = {
      provider: "eventim" as const,
      artistName: "Artist A",
      eventName: "x",
      performers: [],
      venueName: null,
      venueCity: null,
      ticketUrl: null,
      eventUrl: null,
      thumbUrl: null,
    };
    await EventModel.insertMany([
      {
        ...base,
        id: "ok",
        artistId: "a",
        venueLat: 51.23,
        venueLon: 6.78,
        datetime: "2026-11-01T20:00:00",
      },
      {
        ...base,
        id: "past",
        artistId: "a",
        venueLat: 51.23,
        venueLon: 6.78,
        datetime: "2026-09-30T20:00:00",
      },
      {
        ...base,
        id: "far",
        artistId: "a",
        venueLat: 48.14,
        venueLon: 11.58,
        datetime: "2026-11-01T20:00:00",
      },
      {
        ...base,
        id: "other",
        artistId: "zzz",
        venueLat: 51.23,
        venueLon: 6.78,
        datetime: "2026-11-01T20:00:00",
      },
      {
        ...base,
        id: "nogeo",
        artistId: "a",
        venueLat: null,
        venueLon: null,
        datetime: "2026-11-01T20:00:00",
      },
    ]);
    expect((await feedEvents(u._id, NOW)).map((e) => e.id)).toEqual(["ok"]);
  });
});
