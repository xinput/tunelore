import { describe, expect, it, vi } from "vitest";

import { InfosModel, TrackModel } from "../../src/database/Models";
import type { SpotifyTrack } from "../../src/database/schemas/track";
import {
  HttpError,
  IMPORT_BUDGET,
  QueuedHttpClientFactory,
  requestBudget,
} from "../../src/tools/apis/queueHttpClient";
import {
  ImportRequestsModel,
  PendingPlayModel,
} from "../../src/tunelore/models";
import {
  type EnrichDeps,
  enrichPendingPlays,
  IMPORT_REQUESTS_BUCKET_MS,
  type ImportedPlay,
  MAX_TRACK_ATTEMPTS,
  PARKED_RETRY_MS,
  resetImportRequests,
  restoreImportRequests,
  saveImportRequests,
  storePlays,
} from "../../src/tunelore/pendingPlays";
import { ensureWrappedIndexes } from "../../src/tunelore/wrapped/indexes";
import { makeUser, useMemoryMongo } from "./helpers";

useMemoryMongo();

const HOUR_MS = 60 * 60 * 1000;

const play = (trackId: string, at: string): ImportedPlay => ({
  trackId,
  playedAt: new Date(at),
  trackName: trackId,
  artistName: "A",
});

const spotifyTrack = (id: string) =>
  ({
    id,
    name: id,
    duration_ms: 200_000,
    album: { id: `al-${id}` },
    artists: [{ id: `ar-${id}`, name: "A" }],
  }) as unknown as SpotifyTrack;

async function storedTrack(id: string) {
  await TrackModel.create({
    id,
    name: id,
    album: `al-${id}`,
    artists: [`ar-${id}`],
    duration_ms: 180_000,
  });
}

function deps(overrides: Partial<EnrichDeps> = {}): EnrichDeps {
  return {
    lookup: vi.fn(async (_owner: string, id: string) => spotifyTrack(id)),
    search: vi.fn(async () => null),
    storeTrack: vi.fn(async (_owner: string, t: SpotifyTrack) => {
      await storedTrack(t.id);
    }),
    budget: () => ({ left: 100, blockedMs: 0 }),
    sleep: async () => {},
    ...overrides,
  };
}

const failing = (bad: string[]) =>
  vi.fn(async (_owner: string, id: string) => {
    if (bad.includes(id)) throw new Error("broken track");
    return spotifyTrack(id);
  });

describe("enrichPendingPlays failing tracks", () => {
  it("lets tracks after failing ones through on the next run", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      ...["a", "b", "c"].flatMap((id) => [
        play(id, "2020-01-01T09:00:00Z"),
        play(id, "2020-01-02T09:00:00Z"),
      ]),
      play("d", "2020-01-03T09:00:00Z"),
    ]);
    const lookup = failing(["a", "b", "c"]);
    const first = await enrichPendingPlays(deps({ lookup }));
    expect(first.stoppedBy).toBe("errors");

    const second = await enrichPendingPlays(deps({ lookup }));
    expect(lookup.mock.calls.slice(3).map((c) => c[1])).toEqual(["d"]);
    expect(second).toMatchObject({ looked: 1, added: 1, waiting: 6 });
    const a = await PendingPlayModel.findOne({ trackId: "a" }).lean();
    expect(a?.attempts).toBe(1);
    expect(a?.retryAfter!.getTime()).toBeGreaterThan(Date.now());
  });

  it("parks a track after MAX_TRACK_ATTEMPTS failures for a week, keeping its plays", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [play("a", "2020-01-01T09:00:00Z")]);
    await PendingPlayModel.updateMany(
      {},
      { $set: { attempts: MAX_TRACK_ATTEMPTS - 1 } },
    );
    const lookup = failing(["a"]);
    const before = Date.now();
    await enrichPendingPlays(deps({ lookup }));
    expect(lookup).toHaveBeenCalledTimes(1);
    const parked = await PendingPlayModel.findOne().lean();
    expect(parked?.attempts).toBe(MAX_TRACK_ATTEMPTS);
    expect(parked?.retryAfter?.getTime()).toBeGreaterThanOrEqual(
      before + PARKED_RETRY_MS,
    );
    // Inside the week it is not looked up, but its plays still count.
    const r = await enrichPendingPlays(deps({ lookup }));
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(r.waiting).toBe(1);
    // After the week (a broken token fixed since), it is tried again.
    await PendingPlayModel.updateMany({}, { $unset: { retryAfter: 1 } });
    await enrichPendingPlays(deps({ lookup }));
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("does not count a 429 as a failed lookup", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [play("a", "2020-01-01T09:00:00Z")]);
    const lookup = vi.fn(async () => {
      throw new HttpError({ status: 429, statusText: "", body: "" });
    });
    const r = await enrichPendingPlays(deps({ lookup }));
    expect(r.stoppedBy).toBe("rate limit");
    const p = await PendingPlayModel.findOne().lean();
    expect(p?.attempts).toBeUndefined();
    expect(p?.retryAfter).toBeUndefined();
  });
});

describe("pending plays sameAs", () => {
  it("keeps sameAs, so a resolved track dedupes against other versions", async () => {
    const user = await makeUser();
    await InfosModel.create({
      owner: user._id,
      id: "album",
      albumId: "al",
      primaryArtistId: "ar",
      artistIds: ["ar"],
      durationMs: 180_000,
      played_at: new Date("2020-01-01T10:00:20Z"),
    });
    await storePlays(user._id.toString(), [
      { ...play("single", "2020-01-01T10:00:00Z"), sameAs: ["album"] },
    ]);
    expect((await PendingPlayModel.findOne().lean())?.sameAs).toEqual([
      "album",
    ]);
    const r = await enrichPendingPlays(deps());
    expect(r).toMatchObject({ looked: 1, added: 0, waiting: 0 });
    expect(await InfosModel.countDocuments({ owner: user._id })).toBe(1);
  });
});

describe("storePlays in-batch duplicates", () => {
  it("drops plays of the same track (or a version) within a minute", async () => {
    const user = await makeUser();
    await storedTrack("t");
    await storedTrack("u");
    const r = await storePlays(user._id.toString(), [
      play("t", "2020-01-01T10:00:00Z"),
      play("t", "2020-01-01T10:00:59Z"),
      { ...play("u", "2020-01-01T10:00:30Z"), sameAs: ["t"] },
      play("t", "2020-01-01T10:02:00Z"),
    ]);
    expect(r).toEqual({ stored: 2, waiting: 0, duplicates: 2 });
  });
});

describe("played time after stored plays", () => {
  it("re-estimates the neighbours of new plays, not the history between them", async () => {
    const user = await makeUser();
    await storedTrack("t");
    const info = (id: string, at: string, msPlayed: number) => ({
      owner: user._id,
      id,
      albumId: "al",
      primaryArtistId: "ar",
      artistIds: ["ar"],
      durationMs: 180_000,
      msPlayed,
      played_at: new Date(at),
    });
    await InfosModel.insertMany([
      info("x", "2020-01-01T10:00:00Z", 180_000),
      info("next1", "2020-01-01T10:04:00Z", 180_000),
      // Not next to a new play: left alone.
      info("middle", "2020-03-01T10:00:00Z", 1234),
      info("y", "2020-06-01T10:00:00Z", 180_000),
      info("next2", "2020-06-01T10:04:00Z", 180_000),
    ]);
    await storePlays(user._id.toString(), [
      play("t", "2020-01-01T10:02:00Z"),
      play("t", "2020-06-01T10:03:00Z"),
    ]);
    const ms = async (id: string) =>
      (await InfosModel.findOne({ owner: user._id, id }).lean())?.msPlayed;
    expect(await ms("next1")).toBe(120_000);
    expect(await ms("next2")).toBe(60_000);
    expect(await ms("middle")).toBe(1234);
  });
});

describe("wrapped indexes", () => {
  it("indexes plays by owner, track and time for the import dedupe", async () => {
    await ensureWrappedIndexes();
    const names = (await InfosModel.collection.indexes()).map((i) => i.name);
    expect(names).toContain("tl_owner_track_played");
  });
});

describe("import request budget", () => {
  it("restores the import requests saved before a restart", async () => {
    resetImportRequests();
    const now = Date.now();
    const bucket = now - (now % IMPORT_REQUESTS_BUCKET_MS);
    await ImportRequestsModel.create([
      { at: new Date(bucket), count: 5 },
      { at: new Date(bucket - 3 * HOUR_MS), count: 7 },
      { at: new Date(bucket - 30 * HOUR_MS), count: 100 },
    ]);
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://example.test",
      headers: {},
    });
    await restoreImportRequests(factory);
    expect(factory.sentWithin(HOUR_MS, IMPORT_BUDGET)).toBe(5);
    expect(factory.sentWithin(24 * HOUR_MS, IMPORT_BUDGET)).toBe(12);
  });

  it("saves new import requests, and only those", async () => {
    resetImportRequests();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const factory = new QueuedHttpClientFactory({
        baseURL: "https://example.test",
        headers: {},
      });
      await restoreImportRequests(factory);
      const client = factory.createClient({});
      await requestBudget.run(IMPORT_BUDGET, () => client.get("/a"));
      await requestBudget.run(IMPORT_BUDGET, () => client.get("/b"));
      await client.get("/other");
      await saveImportRequests();
      const saved = await ImportRequestsModel.find().lean();
      expect(saved.reduce((n, b) => n + b.count, 0)).toBe(2);

      resetImportRequests();
      const restarted = new QueuedHttpClientFactory({
        baseURL: "https://example.test",
        headers: {},
      });
      await restoreImportRequests(restarted);
      expect(restarted.sentWithin(HOUR_MS, IMPORT_BUDGET)).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
