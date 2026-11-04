import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { haversineKm } from "../../src/tunelore/events/geo";
import { artistRadar, eventFeed, releaseFeed } from "../../src/tunelore/feeds";
import {
  ConcertModel,
  EventModel,
  ReleaseModel,
  WatchlistModel,
} from "../../src/tunelore/models";
import { updateSettings } from "../../src/tunelore/settings";
import {
  addPlays,
  eventFixture,
  makeUser,
  releaseFixture,
  useMemoryMongo,
} from "./helpers";

useMemoryMongo();

const now = new Date("2026-10-01T12:00:00Z");
const HOME = { lat: 51.2277, lon: 6.7735 };

async function watch(
  userId: Awaited<ReturnType<typeof makeUser>>["_id"],
  o: { followed?: string[]; played?: string[] } = {},
) {
  const followed = o.followed ?? [];
  const played = o.played ?? [];
  await WatchlistModel.create({
    userId,
    followedIds: followed,
    playedIds: played,
    names: Object.fromEntries(
      [...followed, ...played].map((i) => [i, i.toUpperCase()]),
    ),
    followScopeMissing: false,
    updatedAt: now,
  });
}

describe("releaseFeed", () => {
  it("an artist both followed and played appears once with both reasons", async () => {
    const u = await makeUser();
    await addPlays(u._id, "a", 25, now);
    await watch(u._id, { followed: ["a"], played: ["a"] });
    await ReleaseModel.create({ ...releaseFixture("r1"), artistId: "a" });
    const feed = await releaseFeed(u._id, now);
    expect(feed).toHaveLength(1);
    expect(feed[0]!.reasons).toEqual({ followed: true, plays: 25 });
  });

  it("reports plays 0 when below the threshold and followed false when only played", async () => {
    const u = await makeUser();
    await addPlays(u._id, "a", 5, now);
    await addPlays(u._id, "b", 30, now);
    await watch(u._id, { followed: ["a"], played: ["b"] });
    await ReleaseModel.create([
      releaseFixture("ra", { artistId: "a" }),
      releaseFixture("rb", { artistId: "b" }),
    ]);
    const feed = await releaseFeed(u._id, now);
    const byId = Object.fromEntries(feed.map((r) => [r.id, r.reasons]));
    expect(byId).toEqual({
      ra: { followed: true, plays: 0 },
      rb: { followed: false, plays: 30 },
    });
  });

  it("shows a joint release for any watched artist on it, with the best reasons", async () => {
    const u = await makeUser();
    await addPlays(u._id, "b", 30, now);
    await watch(u._id, { followed: ["a"], played: ["b"] });
    await ReleaseModel.create(
      releaseFixture("joint", { artistId: "z", artistIds: ["z", "b"] }),
    );
    const feed = await releaseFeed(u._id, now);
    expect(feed.map((r) => r.id)).toEqual(["joint"]);
    expect(feed[0]!.reasons).toEqual({ followed: false, plays: 30 });
  });

  it("hides releases of artists outside the watchlist", async () => {
    const u = await makeUser();
    await watch(u._id, { followed: ["a"] });
    await ReleaseModel.create(releaseFixture("rz", { artistId: "z" }));
    expect(await releaseFeed(u._id, now)).toEqual([]);
  });

  it("sorts releases newest first, ties by firstSeenAt desc", async () => {
    const u = await makeUser();
    await watch(u._id, { followed: ["a"] });
    await ReleaseModel.create([
      releaseFixture("old", { releaseDate: "2026-09-01" }),
      releaseFixture("new", { releaseDate: "2026-09-30" }),
      releaseFixture("tie-early", {
        releaseDate: "2026-09-10",
        firstSeenAt: new Date("2026-09-10T01:00:00Z"),
      }),
      releaseFixture("tie-late", {
        releaseDate: "2026-09-10",
        firstSeenAt: new Date("2026-09-11T01:00:00Z"),
      }),
    ]);
    const feed = await releaseFeed(u._id, now);
    expect(feed.map((r) => r.id)).toEqual([
      "new",
      "tie-late",
      "tie-early",
      "old",
    ]);
  });
});

describe("eventFeed", () => {
  it("reports distance and drops past events", async () => {
    const u = await makeUser();
    await updateSettings(u._id, { events: { ...HOME, radiusKm: 100 } });
    await watch(u._id, { followed: ["a"] });
    await EventModel.create([
      eventFixture("past", { datetime: "2026-09-01T20:00:00" }),
      eventFixture("future", {
        venueLat: 51.4556,
        venueLon: 7.0116,
        datetime: "2026-11-01T20:00:00",
      }),
    ]);
    const feed = await eventFeed(u._id, now);
    expect(feed).toHaveLength(1);
    const expected = haversineKm(HOME.lat, HOME.lon, 51.4556, 7.0116);
    expect(feed[0]!.id).toBe("future");
    expect(feed[0]!.distanceKm).toBe(Math.round(expected * 10) / 10);
  });

  it("marks events the user is going to", async () => {
    const u = await makeUser();
    await updateSettings(u._id, { events: { ...HOME, radiusKm: 100 } });
    await watch(u._id, { followed: ["a"] });
    await EventModel.create([
      eventFixture("ev_77_a", {
        provider: "eventim",
        datetime: "2026-11-01T20:00:00",
      }),
      eventFixture("ev_88_a", {
        provider: "eventim",
        datetime: "2026-11-02T20:00:00",
      }),
    ]);
    await ConcertModel.create({
      userId: u._id,
      eventKey: "eventim:77",
      status: "planning",
    });
    await ConcertModel.create({
      userId: new Types.ObjectId(),
      eventKey: "eventim:88",
      status: "planning",
    });
    const feed = await eventFeed(u._id, now);
    expect(feed.map((e) => [e.id, e.going])).toEqual([
      ["ev_77_a", true],
      ["ev_88_a", false],
    ]);
  });

  it("returns [] when the user has no location", async () => {
    const u = await makeUser();
    await watch(u._id, { followed: ["a"] });
    await EventModel.create(eventFixture("e1"));
    expect(await eventFeed(u._id, now)).toEqual([]);
  });

  it("plays is the max over grouped artists, honouring the threshold", async () => {
    const u = await makeUser();
    await updateSettings(u._id, { events: { ...HOME, radiusKm: 100 } });
    await addPlays(u._id, "a", 25, now);
    await addPlays(u._id, "b", 40, now);
    await addPlays(u._id, "c", 3, now);
    await watch(u._id, { followed: ["c"], played: ["a", "b"] });
    const shared = {
      venueName: "Festival Park",
      datetime: "2026-11-01T20:00:00",
    };
    await EventModel.create([
      eventFixture("ea", { ...shared, artistName: "A", artistId: "a" }),
      eventFixture("eb", { ...shared, artistName: "B", artistId: "b" }),
      eventFixture("ec", {
        venueName: "Solo Hall",
        artistName: "C",
        artistId: "c",
        datetime: "2026-11-02T20:00:00",
      }),
    ]);
    const feed = await eventFeed(u._id, now);
    expect(feed).toHaveLength(2);
    expect(feed[0]!.artists).toHaveLength(2);
    expect(feed[0]!.plays).toBe(40);
    expect(feed[1]!.plays).toBe(0);
  });
});

describe("artistRadar", () => {
  it("lists a joint release on the radar of each of its artists", async () => {
    const u = await makeUser();
    await ReleaseModel.create(
      releaseFixture("joint", { artistId: "z", artistIds: ["z", "a"] }),
    );
    const radar = await artistRadar(u._id, "a", now);
    expect(radar.releases.map((r) => r.id)).toEqual(["joint"]);
  });

  it("returns at most 3 of each", async () => {
    const u = await makeUser();
    await updateSettings(u._id, { events: { ...HOME, radiusKm: 100 } });
    await watch(u._id, { followed: ["a"] });
    await ReleaseModel.create(
      ["01", "02", "03", "04"].map((d) =>
        releaseFixture(`r${d}`, { releaseDate: `2026-09-${d}` }),
      ),
    );
    await EventModel.create(
      ["01", "02", "03", "04"].map((d) =>
        eventFixture(`e${d}`, { datetime: `2026-11-${d}T20:00:00` }),
      ),
    );
    const radar = await artistRadar(u._id, "a", now);
    expect(radar.releases.map((r) => r.id)).toEqual(["r04", "r03", "r02"]);
    expect(radar.events.map((e) => e.id)).toEqual(["e01", "e02", "e03"]);
  });

  it("includes releases of an unwatched artist and no events without location", async () => {
    const u = await makeUser();
    await ReleaseModel.create(releaseFixture("rz", { artistId: "z" }));
    await EventModel.create(eventFixture("ez", { artistId: "z" }));
    const radar = await artistRadar(u._id, "z", now);
    expect(radar.releases.map((r) => r.id)).toEqual(["rz"]);
    expect(radar.releases[0]!.reasons).toEqual({ followed: false, plays: 0 });
    expect(radar.events).toEqual([]);
  });
});
