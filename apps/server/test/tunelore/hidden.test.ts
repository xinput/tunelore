import { describe, expect, it, vi } from "vitest";

import { groupEventsForDisplay } from "../../src/tunelore/events/group";
import { artistRadar, eventFeed } from "../../src/tunelore/feeds";
import {
  hiddenEventIds,
  hideEvents,
  listHiddenEvents,
  unhideEvents,
} from "../../src/tunelore/hidden";
import { EventModel, WatchlistModel } from "../../src/tunelore/models";
import { updateSettings } from "../../src/tunelore/settings";
import { eventFixture, makeUser, useMemoryMongo } from "./helpers";

useMemoryMongo();

const now = new Date("2026-10-01T12:00:00Z");
const HOME = { lat: 51.2277, lon: 6.7735 };

async function userWatching(...ids: string[]) {
  const u = await makeUser();
  await updateSettings(u._id, { events: { ...HOME, radiusKm: 100 } });
  await WatchlistModel.create({
    userId: u._id,
    followedIds: ids,
    playedIds: [],
    names: Object.fromEntries(ids.map((i) => [i, i.toUpperCase()])),
    followScopeMissing: false,
    updatedAt: now,
  });
  return u;
}

describe("hidden events", () => {
  it("hides only existing events, once, and lists them with display data", async () => {
    const u = await userWatching("a");
    await EventModel.create(eventFixture("e1", { eventName: "Show One" }));
    expect(await hideEvents(u._id, ["e1", "e1", "missing"])).toBe(1);
    expect(await hideEvents(u._id, ["e1"])).toBe(0);
    const list = await listHiddenEvents(u._id, now);
    expect(list).toEqual([
      expect.objectContaining({
        eventId: "e1",
        artistName: "A",
        eventName: "Show One",
        datetime: "2026-11-01T20:00:00",
      }),
    ]);
    expect(await hiddenEventIds(u._id)).toEqual(new Set(["e1"]));
  });

  it("removes hidden events from the feed and the artist radar, per user", async () => {
    const u = await userWatching("a");
    const other = await userWatching("a");
    await EventModel.create([eventFixture("e1"), eventFixture("e2")]);
    await hideEvents(u._id, ["e1"]);
    expect((await eventFeed(u._id, now)).map((e) => e.id)).toEqual(["e2"]);
    expect(
      (await artistRadar(u._id, "a", now)).events.map((e) => e.id),
    ).toEqual(["e2"]);
    expect((await eventFeed(other._id, now)).map((e) => e.id).sort()).toEqual([
      "e1",
      "e2",
    ]);
  });

  it("drops one artist from a shared card and keeps the others", async () => {
    const u = await userWatching("a", "b");
    const shared = { venueName: "Hall", datetime: "2026-11-05T20:00:00" };
    await EventModel.create([
      eventFixture("ev_1_a", { ...shared, artistName: "A", artistId: "a" }),
      eventFixture("ev_1_b", { ...shared, artistName: "B", artistId: "b" }),
    ]);
    await hideEvents(u._id, ["ev_1_b"]);
    const [card] = await eventFeed(u._id, now);
    expect(card!.artists.map((a) => a.name)).toEqual(["A"]);
  });

  it("restores hidden events", async () => {
    const u = await userWatching("a");
    await EventModel.create(eventFixture("e1"));
    await hideEvents(u._id, ["e1"]);
    expect(await unhideEvents(u._id, ["e1"])).toBe(1);
    expect((await eventFeed(u._id, now)).map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("hidden events and alerts", () => {
  it("does not re-alert a hidden event after it is restored", async () => {
    const { syncUserEvents } = await import("../../src/tunelore/events/sync");
    const { stubFetch, jsonResponse, eventimProduct } =
      await import("./helpers");
    const { setBaseline } = await import("../../src/tunelore/settings");
    const u = await userWatching("a");
    await WatchlistModel.updateOne(
      { userId: u._id },
      { $set: { names: { a: "Artist A" } } },
    );
    await setBaseline(u._id, "event", now);
    const product = eventimProduct("9", "Artist A", ["Artist A"], {
      geo: { latitude: 51.23, longitude: 6.78 },
    });
    stubFetch(() => jsonResponse({ totalPages: 1, products: [product] }));
    await EventModel.create(
      eventFixture("ev_9_artista", { artistName: "Artist A" }),
    );
    await hideEvents(u._id, ["ev_9_artista"]);
    const notifier = vi.fn();
    await syncUserEvents(u._id, { notifier, now: () => now });
    expect(notifier).not.toHaveBeenCalled();
    await unhideEvents(u._id, ["ev_9_artista"]);
    await syncUserEvents(u._id, { notifier, now: () => now });
    expect(notifier).not.toHaveBeenCalled();
  });

  it("lists only upcoming hidden events and forgets past ones", async () => {
    const u = await userWatching("a");
    await EventModel.create([
      eventFixture("past", { datetime: "2026-09-01T20:00:00" }),
      eventFixture("soon", { datetime: "2026-11-01T20:00:00" }),
    ]);
    await hideEvents(u._id, ["past", "soon"]);
    expect((await listHiddenEvents(u._id, now)).map((h) => h.eventId)).toEqual([
      "soon",
    ]);
    expect(await hiddenEventIds(u._id)).toEqual(new Set(["soon"]));
  });
});

describe("display events carry their source ids per artist", () => {
  it("lists eventIds for each artist", () => {
    const [card] = groupEventsForDisplay([
      eventFixture("ev_1_a", {
        venueName: "H",
        artistName: "A",
        artistId: "a",
      }),
      eventFixture("ev_1_b", {
        venueName: "H",
        artistName: "B",
        artistId: "b",
      }),
    ]);
    expect(card!.artists).toEqual([
      { name: "A", artistId: "a", eventIds: ["ev_1_a"] },
      { name: "B", artistId: "b", eventIds: ["ev_1_b"] },
    ]);
  });
});
