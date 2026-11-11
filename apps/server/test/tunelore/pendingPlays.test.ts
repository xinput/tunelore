import { describe, expect, it, vi } from "vitest";

import { InfosModel, TrackModel } from "../../src/database/Models";
import type { SpotifyTrack } from "../../src/database/schemas/track";
import { HttpError } from "../../src/tools/apis/queueHttpClient";
import { PendingPlayModel } from "../../src/tunelore/models";
import { searchKey } from "../../src/tunelore/nameMatch";
import {
  clearLookupStats,
  type EnrichDeps,
  enrichPendingPlays,
  type ImportedPlay,
  importBudget,
  lookupStats,
  MAX_FAILURES_IN_A_ROW,
  pendingTotals,
  REQUESTS_PER_SEARCH,
  REQUESTS_PER_TRACK,
  storePlays,
  tracksPerHour,
} from "../../src/tunelore/pendingPlays";
import { makeUser, playTrack } from "./helpers";
import { useMemoryMongo } from "./helpers";

useMemoryMongo();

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
    duration_ms: 200_000,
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

describe("storePlays", () => {
  it("stores known tracks at once and parks the rest", async () => {
    const user = await makeUser();
    await storedTrack("known");
    const r = await storePlays(user._id.toString(), [
      play("known", "2020-01-01T10:00:00Z"),
      play("new", "2020-01-01T10:05:00Z"),
    ]);
    expect(r).toEqual({ stored: 1, waiting: 1, duplicates: 0 });
    const infos = await InfosModel.find({ owner: user._id }).lean();
    expect(infos.map((i) => [i.id, i.albumId, i.primaryArtistId])).toEqual([
      ["known", "al-known", "ar-known"],
    ]);
    expect(
      (await PendingPlayModel.find().lean()).map((p) => p.trackId),
    ).toEqual(["new"]);
  });

  it("skips plays already stored and parks a re-upload only once", async () => {
    const user = await makeUser();
    await storedTrack("known");
    await playTrack(user._id, "known", "ar-known", [
      new Date("2020-01-01T10:00:30Z"),
    ]);
    const plays = [
      play("known", "2020-01-01T10:00:00Z"),
      play("new", "2020-01-01T11:00:00Z"),
    ];
    const first = await storePlays(user._id.toString(), plays);
    await storePlays(user._id.toString(), plays);
    expect(first.duplicates).toBe(1);
    expect(await InfosModel.countDocuments()).toBe(1);
    expect(await PendingPlayModel.countDocuments()).toBe(1);
  });
});

describe("enrichPendingPlays", () => {
  it("looks up the most-played track first and turns its plays into plays", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      play("once", "2020-01-01T09:00:00Z"),
      play("twice", "2020-01-01T10:00:00Z"),
      play("twice", "2020-01-02T10:00:00Z"),
    ]);
    const d = deps();
    const r = await enrichPendingPlays(d);
    expect((d.lookup as any).mock.calls.map((c: string[]) => c[1])).toEqual([
      "twice",
      "once",
    ]);
    expect(r).toMatchObject({
      looked: 2,
      added: 3,
      waiting: 0,
      stoppedBy: "done",
    });
    expect(await InfosModel.countDocuments({ owner: user._id })).toBe(3);
    expect(await PendingPlayModel.countDocuments()).toBe(0);
  });

  it("stops when the hourly budget cannot pay for another track", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      play("a", "2020-01-01T09:00:00Z"),
      play("b", "2020-01-01T10:00:00Z"),
    ]);
    let left = REQUESTS_PER_TRACK;
    const d = deps({
      budget: () => ({ left, blockedMs: 0 }),
      storeTrack: async (_o, t) => {
        left -= REQUESTS_PER_TRACK;
        await storedTrack(t.id);
      },
    });
    const r = await enrichPendingPlays(d);
    expect(r).toMatchObject({ looked: 1, waiting: 1, stoppedBy: "budget" });
  });

  it("spends at most the per-run share of the hourly budget", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      play("a", "2020-01-01T09:00:00Z"),
      play("b", "2020-01-01T10:00:00Z"),
      play("c", "2020-01-01T11:00:00Z"),
    ]);
    let spent = 0;
    const d = deps({
      // Requests of an hour ago expire as fast as this run sends new ones:
      // `left` stays the same, only the run's own count shows the spend.
      budget: () => ({
        left: 100,
        blockedMs: 0,
        perRun: 2 * REQUESTS_PER_TRACK,
        spentThisRun: spent,
      }),
      storeTrack: async (_o, t) => {
        spent += REQUESTS_PER_TRACK;
        await storedTrack(t.id);
      },
    });
    const r = await enrichPendingPlays(d);
    expect(r).toMatchObject({ looked: 2, waiting: 1, stoppedBy: "budget" });
  });

  it("skips a search the run cannot pay for and looks up a cheaper track", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      {
        trackId: searchKey("Song", "Band"),
        playedAt: new Date("2020-01-01T09:00:00Z"),
        trackName: "Song",
        artistName: "Band",
      },
      {
        trackId: searchKey("Song", "Band"),
        playedAt: new Date("2020-01-02T09:00:00Z"),
        trackName: "Song",
        artistName: "Band",
      },
      play("a", "2020-01-01T10:00:00Z"),
    ]);
    const d = deps({
      budget: () => ({
        left: 100,
        blockedMs: 0,
        perRun: REQUESTS_PER_TRACK,
        spentThisRun: 0,
      }),
    });
    const r = await enrichPendingPlays(d);
    expect(d.search).not.toHaveBeenCalled();
    expect(r).toMatchObject({ looked: 1, waiting: 2, stoppedBy: "budget" });
  });

  it("records the requests of found tracks only", async () => {
    clearLookupStats();
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      play("a", "2020-01-01T09:00:00Z"),
      play("gone", "2020-01-01T10:00:00Z"),
    ]);
    const d = deps({
      lookup: vi.fn(async (_o: string, id: string) =>
        id === "gone" ? null : spotifyTrack(id),
      ),
    });
    await enrichPendingPlays(d);
    expect(lookupStats(60_000)).toEqual({
      tracks: 2,
      found: 1,
      requestsPerFound: REQUESTS_PER_TRACK,
    });
  });

  it("stops at a 429 and keeps the plays pending", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [play("a", "2020-01-01T09:00:00Z")]);
    const d = deps({
      lookup: async () => {
        throw new HttpError({
          status: 429,
          statusText: "",
          body: "",
          retryAfterMs: 83_283_000,
        });
      },
    });
    const r = await enrichPendingPlays(d);
    expect(r).toMatchObject({ looked: 0, waiting: 1, stoppedBy: "rate limit" });
  });

  it("does not ask Spotify while a long 429 blocks the client", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [play("a", "2020-01-01T09:00:00Z")]);
    const d = deps({ budget: () => ({ left: 100, blockedMs: 60_000 }) });
    const r = await enrichPendingPlays(d);
    expect(d.lookup).not.toHaveBeenCalled();
    expect(r.stoppedBy).toBe("rate limit");
  });

  it("stops after failed lookups in a row and waits between them", async () => {
    const user = await makeUser();
    await storePlays(
      user._id.toString(),
      ["a", "b", "c", "d", "e"].map((id) => play(id, "2020-01-01T09:00:00Z")),
    );
    const sleep = vi.fn(async () => {});
    const lookup = vi.fn(async () => {
      throw new HttpError({
        status: 400,
        statusText: "Bad Request",
        body: '{"error":"invalid_client"}',
      });
    });
    const r = await enrichPendingPlays(deps({ lookup, sleep }));
    expect(lookup).toHaveBeenCalledTimes(MAX_FAILURES_IN_A_ROW);
    expect(sleep).toHaveBeenCalledTimes(MAX_FAILURES_IN_A_ROW - 1);
    expect(r).toMatchObject({ looked: 0, waiting: 5, stoppedBy: "errors" });
  });

  it("keeps going when a failure is followed by a success", async () => {
    const user = await makeUser();
    await storePlays(
      user._id.toString(),
      ["a", "b", "c", "d"].map((id) => play(id, "2020-01-01T09:00:00Z")),
    );
    let calls = 0;
    const lookup = vi.fn(async (_owner: string, id: string) => {
      calls += 1;
      if (calls % 2 === 1) throw new Error("flaky");
      return spotifyTrack(id);
    });
    const r = await enrichPendingPlays(deps({ lookup }));
    expect(lookup).toHaveBeenCalledTimes(4);
    expect(r).toMatchObject({ looked: 2, stoppedBy: "done" });
  });

  it("drops plays of a track Spotify no longer has", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      play("gone", "2020-01-01T09:00:00Z"),
    ]);
    const r = await enrichPendingPlays(deps({ lookup: async () => null }));
    expect(r).toMatchObject({ gone: 1, waiting: 0 });
    expect(await InfosModel.countDocuments()).toBe(0);
  });
});

describe("enrichPendingPlays search keys", () => {
  it("searches Spotify for plays without a track id", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      {
        trackId: searchKey("Song", "Band"),
        playedAt: new Date("2020-01-01T09:00:00Z"),
        trackName: "Song",
        artistName: "Band",
      },
    ]);
    const d = deps({ search: vi.fn(async () => spotifyTrack("found")) });
    const r = await enrichPendingPlays(d);
    expect(d.search).toHaveBeenCalledWith(user._id.toString(), "Song", "Band");
    expect(d.lookup).not.toHaveBeenCalled();
    expect(r).toMatchObject({ looked: 1, added: 1, waiting: 0 });
    expect((await InfosModel.findOne({ owner: user._id }).lean())?.id).toBe(
      "found",
    );
  });
});

describe("storePlays sameAs", () => {
  it("counts a stored play of another version as duplicate", async () => {
    const user = await makeUser();
    await storedTrack("single");
    await playTrack(user._id, "album", "ar-album", [
      new Date("2020-01-01T10:00:20Z"),
    ]);
    const r = await storePlays(user._id.toString(), [
      {
        ...play("single", "2020-01-01T10:00:00Z"),
        sameAs: ["single", "album"],
      },
    ]);
    expect(r).toEqual({ stored: 0, waiting: 0, duplicates: 1 });
  });
});

describe("importBudget", () => {
  it("splits the hourly share over the runs", () => {
    expect(importBudget(2000)).toEqual({
      perDay: 2000,
      perHour: 84,
      perRun: 14,
    });
  });

  it("keeps to the hourly share when one run could not pay for a search", () => {
    expect(importBudget(400)).toEqual({
      perDay: 400,
      perHour: 17,
      perRun: null,
    });
  });
});

describe("tracksPerHour", () => {
  it("counts whole lookups per run", () => {
    // 14 requests a run: 4 lookups of 3, six runs an hour.
    expect(tracksPerHour(importBudget(2000), REQUESTS_PER_TRACK)).toBe(24);
  });

  it("counts whole lookups of the hourly share when runs are not split", () => {
    expect(tracksPerHour(importBudget(400), REQUESTS_PER_TRACK)).toBe(5);
  });

  it("is 0 when the budget cannot pay for one lookup", () => {
    expect(tracksPerHour(importBudget(24), REQUESTS_PER_SEARCH)).toBe(0);
  });
});

describe("pendingTotals", () => {
  it("counts pending plays and their distinct tracks", async () => {
    const user = await makeUser();
    await storePlays(user._id.toString(), [
      play("a", "2020-01-01T09:00:00Z"),
      play("a", "2020-01-02T09:00:00Z"),
      play("b", "2020-01-01T10:00:00Z"),
    ]);
    expect(await pendingTotals()).toEqual({ plays: 3, tracks: 2 });
  });

  it("is zero without pending plays", async () => {
    expect(await pendingTotals()).toEqual({ plays: 0, tracks: 0 });
  });
});
