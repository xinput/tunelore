import { describe, expect, it } from "vitest";

import { InfosModel, UserModel } from "../../src/database/Models";
import { HttpError } from "../../src/tools/apis/queueHttpClient";
import { WatchlistModel } from "../../src/tunelore/models";
import { getPlayCounts } from "../../src/tunelore/playCounts";
import { updateSettings } from "../../src/tunelore/settings";
import { untrackArtist, retrackArtist } from "../../src/tunelore/untracked";
import {
  rebuildWatchlist,
  unwatchArtist,
  watchedIds,
  type FollowSource,
} from "../../src/tunelore/watchlist";
import { addPlays, makeUser, useMemoryMongo } from "./helpers";

useMemoryMongo();

const NOW = new Date("2026-10-01T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const follows = (...artists: { id: string; name: string }[]) =>
  ({ followedArtists: async () => artists }) as unknown as FollowSource;

describe("watchlist", () => {
  it("combines followed artists and played artists above the threshold", async () => {
    const u = await makeUser();
    await addPlays(u._id, "played20", 20, daysAgo(10));
    await addPlays(u._id, "played19", 19, daysAgo(10));
    const w = await rebuildWatchlist(
      u._id,
      follows({ id: "f1", name: "F One" }),
      NOW,
    );
    expect(w.followedIds).toEqual(["f1"]);
    expect(w.playedIds).toEqual(["played20"]);
    expect(w.names.f1).toBe("F One");
    expect(w.followScopeMissing).toBe(false);
  });

  it("ignores plays outside the window", async () => {
    const u = await makeUser();
    await addPlays(u._id, "old", 25, daysAgo(181));
    await addPlays(u._id, "edge", 20, daysAgo(179));
    const w = await rebuildWatchlist(u._id, follows(), NOW);
    expect(w.playedIds).toEqual(["edge"]);
  });

  it("counts only the primary artist", async () => {
    const u = await makeUser();
    await InfosModel.insertMany(
      Array.from({ length: 25 }, () => ({
        owner: u._id,
        id: "t",
        albumId: "al",
        primaryArtistId: "main",
        artistIds: ["main", "guest"],
        durationMs: 1,
        played_at: daysAgo(1),
      })),
    );
    const counts = await getPlayCounts(u._id, 180, NOW);
    expect(counts.get("main")).toBe(25);
    expect(counts.has("guest")).toBe(false);
  });

  it("falls back to played artists when the follow scope is missing", async () => {
    const u = await makeUser();
    await addPlays(u._id, "p", 30, daysAgo(1));
    const denied = {
      followedArtists: async () => {
        throw new HttpError({ status: 403, statusText: "Forbidden", body: "" });
      },
    };
    const w = await rebuildWatchlist(
      u._id,
      denied as unknown as FollowSource,
      NOW,
    );
    expect(w.followScopeMissing).toBe(true);
    expect(w.followedIds).toEqual([]);
    expect(w.playedIds).toEqual(["p"]);
  });

  it("propagates other follow errors", async () => {
    const u = await makeUser();
    const broken = {
      followedArtists: async () => {
        throw new HttpError({ status: 500, statusText: "Boom", body: "" });
      },
    };
    await expect(
      rebuildWatchlist(u._id, broken as unknown as FollowSource, NOW),
    ).rejects.toThrow(HttpError);
  });

  it("uses per-user threshold and window", async () => {
    const u = await makeUser();
    await updateSettings(u._id, { scope: { playThreshold: 5, windowDays: 7 } });
    await addPlays(u._id, "a", 5, daysAgo(6));
    await addPlays(u._id, "b", 50, daysAgo(8));
    const w = await rebuildWatchlist(u._id, follows(), NOW);
    expect(w.playedIds).toEqual(["a"]);
  });

  it("orders played by count desc and deduplicates watchedIds", async () => {
    const u = await makeUser();
    await addPlays(u._id, "low", 20, daysAgo(1));
    await addPlays(u._id, "high", 30, daysAgo(1));
    const w = await rebuildWatchlist(
      u._id,
      follows({ id: "low", name: "Low" }, { id: "f", name: "F" }),
      NOW,
    );
    expect(w.playedIds).toEqual(["high", "low"]);
    expect(watchedIds(w)).toEqual(["low", "f", "high"]);
  });

  it("leaves blacklisted artists out of followed and played", async () => {
    const u = await makeUser();
    await UserModel.updateOne(
      { _id: u._id },
      { $set: { "settings.blacklistedArtists": ["f1", "p1"] } },
    );
    await addPlays(u._id, "p1", 30, daysAgo(1));
    await addPlays(u._id, "p2", 30, daysAgo(1));
    const w = await rebuildWatchlist(
      u._id,
      follows({ id: "f1", name: "F One" }, { id: "f2", name: "F Two" }),
      NOW,
    );
    expect(w.followedIds).toEqual(["f2"]);
    expect(w.playedIds).toEqual(["p2"]);
    expect(watchedIds(w)).toEqual(["f2", "p2"]);
  });

  it("unwatchArtist drops an artist from the stored watchlist at once", async () => {
    const u = await makeUser();
    await addPlays(u._id, "a", 30, daysAgo(1));
    await addPlays(u._id, "b", 30, daysAgo(1));
    await rebuildWatchlist(u._id, follows({ id: "a", name: "A" }), NOW);
    await unwatchArtist(u._id, "a");
    const stored = await WatchlistModel.findOne({ userId: u._id }).lean();
    expect(stored?.followedIds).toEqual([]);
    expect(stored?.playedIds).toEqual(["b"]);
  });

  it("leaves untracked artists out until they are tracked again", async () => {
    const u = await makeUser();
    await addPlays(u._id, "p1", 30, daysAgo(1));
    await rebuildWatchlist(u._id, follows({ id: "f1", name: "F" }), NOW);
    await untrackArtist(u._id, "p1", "P One");
    await untrackArtist(u._id, "f1", "F");
    const stored = await WatchlistModel.findOne({ userId: u._id }).lean();
    expect(watchedIds(stored!)).toEqual([]);
    const w = await rebuildWatchlist(
      u._id,
      follows({ id: "f1", name: "F" }),
      NOW,
    );
    expect(watchedIds(w)).toEqual([]);
    await retrackArtist(u._id, "p1");
    const back = await rebuildWatchlist(
      u._id,
      follows({ id: "f1", name: "F" }),
      NOW,
    );
    expect(watchedIds(back)).toEqual(["p1"]);
  });
});
