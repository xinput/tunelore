import { afterEach, describe, expect, it, vi } from "vitest";

import type { SpotifySearchTrack } from "../../../src/tools/apis/spotifyApi";
import {
  createLastfmClient,
  LastfmError,
  pickSpotifyMatch,
} from "../../../src/tunelore/weekly/lastfm";
import { jsonResponse, stubFetch } from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function result(id: string, name: string, artist: string): SpotifySearchTrack {
  return {
    id,
    name,
    uri: `spotify:track:${id}`,
    artists: [{ id: artist.toLowerCase(), name: artist }],
  };
}

describe("createLastfmClient", () => {
  it("sends method, artist, key, json format and limit 20 for similar artists", async () => {
    const fetch = stubFetch(() =>
      jsonResponse({
        similarartists: { artist: [{ name: "Deftones", match: "0.87" }] },
      }),
    );
    const client = createLastfmClient("KEY", { sleep: async () => {} });
    expect(await client.similarArtists("Korn")).toEqual([
      { name: "Deftones", match: 0.87 },
    ]);
    const url: URL =
      fetch.mock.calls[0]![0] instanceof URL
        ? fetch.mock.calls[0]![0]
        : new URL(String(fetch.mock.calls[0]![0]));
    expect(url.origin + url.pathname).toBe(
      "https://ws.audioscrobbler.com/2.0/",
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      method: "artist.getsimilar",
      artist: "Korn",
      api_key: "KEY",
      format: "json",
      limit: "20",
    });
  });

  it("asks for 10 top tracks", async () => {
    const fetch = stubFetch(() => jsonResponse({ toptracks: { track: [] } }));
    const client = createLastfmClient("KEY", { sleep: async () => {} });
    await client.topTracks("Korn");
    const url = new URL(String(fetch.mock.calls[0]![0]));
    expect(url.searchParams.get("method")).toBe("artist.gettoptracks");
    expect(url.searchParams.get("limit")).toBe("10");
  });

  it("passes an abort signal so a hung request times out", async () => {
    const fetch = stubFetch(() =>
      jsonResponse({ similarartists: { artist: [] } }),
    );
    const client = createLastfmClient("KEY", { sleep: async () => {} });
    await client.similarArtists("Korn");
    expect(fetch.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("maps top tracks", async () => {
    stubFetch(() =>
      jsonResponse({
        toptracks: {
          track: [{ name: "Change", artist: { name: "Deftones" } }],
        },
      }),
    );
    const client = createLastfmClient("KEY", { sleep: async () => {} });
    expect(await client.topTracks("Deftones")).toEqual([
      { title: "Change", artist: "Deftones" },
    ]);
  });

  it("waits gapMs between requests", async () => {
    stubFetch(() => jsonResponse({ similarartists: { artist: [] } }));
    const sleep = vi.fn(async () => {});
    const client = createLastfmClient("KEY", { sleep });
    await client.similarArtists("A");
    expect(sleep).not.toHaveBeenCalled();
    await client.similarArtists("B");
    expect(sleep).toHaveBeenCalledWith(250);
  });

  it("throws LastfmError on an error body such as rate limit 29", async () => {
    stubFetch(() => jsonResponse({ error: 29, message: "Rate limit" }));
    const client = createLastfmClient("KEY", { sleep: async () => {} });
    await expect(client.similarArtists("A")).rejects.toBeInstanceOf(
      LastfmError,
    );
  });

  it("throws LastfmError on a non-2xx response", async () => {
    stubFetch(() => new Response("down", { status: 503 }));
    const client = createLastfmClient("KEY", { sleep: async () => {} });
    await expect(client.topTracks("A")).rejects.toBeInstanceOf(LastfmError);
  });
});

describe("pickSpotifyMatch", () => {
  it("requires the exact normalized primary artist and title", () => {
    expect(
      pickSpotifyMatch("Change", "Deftones", [
        result("1", "Change", "Deftones Tribute Band"),
        result("2", "Changes", "Deftones"),
        result("3", "Change (In the House of Flies)", "deftones"),
      ])?.id,
    ).toBe("3");
    expect(
      pickSpotifyMatch("Change", "Deftones", [result("1", "Change", "Other")]),
    ).toBeUndefined();
  });

  it("prefers a studio version", () => {
    expect(
      pickSpotifyMatch("Song", "A", [
        result("live", "Song - Live", "A"),
        result("studio", "Song", "A"),
      ])?.id,
    ).toBe("studio");
    expect(
      pickSpotifyMatch("Song", "A", [
        result("rm", "Song - Remastered 2011", "A"),
      ])?.id,
    ).toBe("rm");
  });

  it("keeps a live version when the Last.fm title asks for it", () => {
    expect(
      pickSpotifyMatch("Song (Live)", "A", [
        result("studio", "Song", "A"),
        result("live", "Song - Live", "A"),
      ])?.id,
    ).toBe("live");
  });
});
