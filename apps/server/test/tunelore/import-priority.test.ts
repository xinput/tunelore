import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HttpError,
  IMPORT_BUDGET,
  requestBudget,
} from "../../src/tools/apis/queueHttpClient";
import { SpotifyAPI } from "../../src/tools/apis/spotifyApi";
import { makeUser, stubFetch, useMemoryMongo } from "./helpers";

useMemoryMongo();

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A user whose access token is valid, so no refresh is attempted. */
async function tokenUser() {
  return makeUser({
    accessToken: "token",
    refreshToken: "refresh",
    expiresIn: Date.now() + 60 * 60 * 1000,
  });
}

/** 429 with Retry-After 0: short enough that it never blocks the client. */
const rateLimited = () =>
  stubFetch(
    () =>
      new Response("rate limited", {
        status: 429,
        headers: { "retry-after": "0" },
      }),
  );

describe("the history import's album and artist lookups", () => {
  // Regression: these ran at normal priority, so a 429 was retried five times
  // and a long Retry-After blocked every Spotify call in the app. The 429 that
  // paused Tunelore for 7 h 40 min came from /v1/artists/:id under the import.
  it("goes out at low priority, so a 429 is not retried", async () => {
    const user = await tokenUser();
    const fetchMock = rateLimited();
    const api = new SpotifyAPI(user._id.toString());

    await requestBudget.run(IMPORT_BUDGET, async () => {
      await expect(api.getArtist("artist1")).rejects.toBeInstanceOf(HttpError);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("hands the 429 to the caller instead of swallowing it", async () => {
    const user = await tokenUser();
    rateLimited();
    const api = new SpotifyAPI(user._id.toString());

    await requestBudget.run(IMPORT_BUDGET, async () => {
      await expect(api.getAlbum("album1")).rejects.toMatchObject({
        status: 429,
      });
    });
  });

  it("still returns undefined for a non-429 failure", async () => {
    const user = await tokenUser();
    stubFetch(() => new Response("boom", { status: 500 }));
    const api = new SpotifyAPI(user._id.toString());

    await requestBudget.run(IMPORT_BUDGET, async () => {
      expect(await api.getArtist("artist1")).toBeUndefined();
      expect(await api.getAlbum("album1")).toBeUndefined();
    });
  });
});

describe("album and artist lookups outside the import", () => {
  it("keeps retrying and swallowing, as the pages and the poll expect", async () => {
    const user = await tokenUser();
    const fetchMock = rateLimited();
    const api = new SpotifyAPI(user._id.toString());

    expect(await api.getArtist("artist1")).toBeUndefined();
    // The first attempt plus the five retries of a normal-priority request.
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
});
