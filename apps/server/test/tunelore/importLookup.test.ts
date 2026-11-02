import { describe, expect, it, vi } from "vitest";

import { TrackModel } from "../../src/database/Models";
import type { SpotifyTrack } from "../../src/database/schemas/track";
import { HttpError } from "../../src/tools/apis/queueHttpClient";
import {
  LOOKUP_PACE_MS,
  lookupTrack,
  lookupTracks,
} from "../../src/tunelore/importLookup";
import { useMemoryMongo } from "./helpers";

useMemoryMongo();

const track = (id: string) =>
  ({
    id,
    name: id,
    duration_ms: 1000,
    album: { id: `al-${id}` },
    artists: [{ id: `ar-${id}`, name: "A" }],
  }) as unknown as SpotifyTrack;

const rateLimited = (retryAfterMs?: number) =>
  new HttpError({ status: 429, statusText: "", body: "", retryAfterMs });

describe("lookupTrack", () => {
  it("waits for Retry-After on a 429 and asks again", async () => {
    const lookup = vi
      .fn()
      .mockRejectedValueOnce(rateLimited(90_000))
      .mockResolvedValueOnce(track("t1"));
    const sleep = vi.fn(async () => {});
    expect(await lookupTrack("t1", { lookup, sleep })).toEqual(track("t1"));
    expect(sleep).toHaveBeenCalledWith(90_000);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("returns null for a track Spotify does not have", async () => {
    const lookup = vi.fn(async () => null);
    expect(await lookupTrack("gone", { lookup, sleep: async () => {} })).toBe(
      null,
    );
  });

  it("gives up after repeated other errors", async () => {
    const lookup = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(
      lookupTrack("t1", { lookup, sleep: async () => {} }),
    ).rejects.toThrow("boom");
    expect(lookup).toHaveBeenCalledTimes(6);
  });
});

describe("lookupTracks", () => {
  it("takes stored tracks from the database and asks Spotify for the rest", async () => {
    await TrackModel.create({
      id: "stored",
      name: "Stored",
      album: "al-stored",
      artists: ["ar-stored"],
      duration_ms: 2000,
    });
    const lookup = vi.fn(async (id: string) =>
      id === "gone" ? null : track(id),
    );
    const sleep = vi.fn(async () => {});
    const result = await lookupTracks(["new1", "stored", "gone", "new2"], {
      lookup,
      sleep,
    });
    expect(lookup.mock.calls.map((c) => c[0])).toEqual([
      "new1",
      "gone",
      "new2",
    ]);
    expect(result.map((t) => t?.id)).toEqual([
      "new1",
      "stored",
      undefined,
      "new2",
    ]);
    expect(result[1]).toMatchObject({
      album: { id: "al-stored" },
      artists: [{ id: "ar-stored" }],
      duration_ms: 2000,
    });
    // paced between Spotify lookups, not before the first
    expect(sleep.mock.calls).toEqual([[LOOKUP_PACE_MS], [LOOKUP_PACE_MS]]);
  });
});
