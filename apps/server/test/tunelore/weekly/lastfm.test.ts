import { afterEach, describe, expect, it, vi } from "vitest";

import type { SpotifySearchTrack } from "../../../src/tools/apis/spotifyApi";
import {
  createLastfmClient,
  LastfmError,
  pickSpotifyMatch,
  similarTracks,
  type LastfmClient,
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

function fakeLastfm(
  similar: Record<string, { name: string; match: number }[]>,
  top: Record<string, string[]>,
): LastfmClient & {
  similarArtists: ReturnType<typeof vi.fn>;
  topTracks: ReturnType<typeof vi.fn>;
} {
  return {
    similarArtists: vi.fn(async (a: string) => similar[a] ?? []),
    topTracks: vi.fn(async (a: string) =>
      (top[a] ?? []).map((title) => ({ title, artist: a })),
    ),
  };
}

const fakeSpotify = () => ({
  searchTracks: vi.fn(async (title: string, artist: string) => [
    result(`${artist}:${title}`, title, artist),
  ]),
});

const nothingPlayed = () => ({
  ids: new Set<string>(),
  keys: new Set<string>(),
});

describe("similarTracks", () => {
  it("ranks similar artists by summed match and drops seeds", async () => {
    const lastfm = fakeLastfm(
      {
        A: [
          { name: "C", match: 0.9 },
          { name: "B", match: 0.8 },
        ],
        B: [
          { name: "D", match: 0.5 },
          { name: "C", match: 0.3 },
        ],
      },
      { C: ["c1"], D: ["d1"], B: ["b1"] },
    );
    const tracks = await similarTracks(
      { seeds: ["A", "B"], played: nothingPlayed(), limit: 10 },
      { lastfm, spotify: fakeSpotify() },
    );
    expect(tracks.map((t) => t.id)).toEqual(["C:c1", "D:d1"]);
    expect(tracks[0]).toEqual({
      id: "C:c1",
      uri: "spotify:track:C:c1",
      artistName: "C",
      title: "c1",
      source: "recommendation",
    });
  });

  it("keeps max 2 unplayed tracks per artist and skips played ids and keys", async () => {
    const lastfm = fakeLastfm(
      { A: [{ name: "C", match: 1 }] },
      { C: ["played-key", "played-id", "c1", "c2", "c3"] },
    );
    const played = {
      ids: new Set(["C:played-id"]),
      keys: new Set(["c|played key"]),
    };
    const spotify = fakeSpotify();
    const tracks = await similarTracks(
      { seeds: ["A"], played, limit: 10 },
      { lastfm, spotify },
    );
    expect(tracks.map((t) => t.title)).toEqual(["c1", "c2"]);
    expect(spotify.searchTracks).not.toHaveBeenCalledWith("played-key", "C");
  });

  it("stops at the limit", async () => {
    const lastfm = fakeLastfm(
      {
        A: [
          { name: "C", match: 1 },
          { name: "D", match: 0.5 },
        ],
      },
      { C: ["c1", "c2"], D: ["d1"] },
    );
    const tracks = await similarTracks(
      { seeds: ["A"], played: nothingPlayed(), limit: 1 },
      { lastfm, spotify: fakeSpotify() },
    );
    expect(tracks.map((t) => t.title)).toEqual(["c1"]);
    expect(lastfm.topTracks).toHaveBeenCalledTimes(1);
  });

  it("returns tracks collected before a Last.fm error", async () => {
    const lastfm = fakeLastfm(
      {
        A: [
          { name: "C", match: 1 },
          { name: "D", match: 0.5 },
        ],
      },
      { C: ["c1"] },
    );
    lastfm.topTracks.mockImplementation(async (a: string) => {
      if (a === "D") throw new LastfmError(29, "Rate limit");
      return [{ title: "c1", artist: "C" }];
    });
    const tracks = await similarTracks(
      { seeds: ["A"], played: nothingPlayed(), limit: 10 },
      { lastfm, spotify: fakeSpotify() },
    );
    expect(tracks.map((t) => t.title)).toEqual(["c1"]);
  });

  it("skips a seed or similar artist that Last.fm does not know (error 6)", async () => {
    const lastfm = fakeLastfm(
      {
        B: [
          { name: "C", match: 1 },
          { name: "D", match: 0.5 },
        ],
      },
      { D: ["d1"] },
    );
    lastfm.similarArtists.mockImplementation(async (a: string) => {
      if (a === "Unknown") throw new LastfmError(6, "Artist not found");
      return [
        { name: "C", match: 1 },
        { name: "D", match: 0.5 },
      ];
    });
    lastfm.topTracks.mockImplementation(async (a: string) => {
      if (a === "C") throw new LastfmError(6, "Artist not found");
      return [{ title: "d1", artist: "D" }];
    });
    const tracks = await similarTracks(
      { seeds: ["Unknown", "B"], played: nothingPlayed(), limit: 10 },
      { lastfm, spotify: fakeSpotify() },
    );
    expect(tracks.map((t) => t.title)).toEqual(["d1"]);
  });

  it("skips tracks without a Spotify match or whose search fails", async () => {
    const lastfm = fakeLastfm(
      { A: [{ name: "C", match: 1 }] },
      { C: ["nomatch", "fails", "c1"] },
    );
    const spotify = {
      searchTracks: vi.fn(async (title: string, artist: string) => {
        if (title === "fails") throw new Error("spotify down");
        return title === "nomatch"
          ? []
          : [result(`${artist}:${title}`, title, artist)];
      }),
    };
    const tracks = await similarTracks(
      { seeds: ["A"], played: nothingPlayed(), limit: 10 },
      { lastfm, spotify },
    );
    expect(tracks.map((t) => t.title)).toEqual(["c1"]);
  });
});
