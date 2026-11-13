import { describe, expect, it, vi } from "vitest";

import type { DeezerClient } from "../../../src/tunelore/weekly/deezer";
import {
  LastfmError,
  type LastfmClient,
} from "../../../src/tunelore/weekly/lastfm";
import { artistKey, trackKey } from "../../../src/tunelore/weekly/normalize";
import {
  recommendTracks,
  type RecommendInput,
} from "../../../src/tunelore/weekly/recommend";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

/** Three tracks per artist: "<artist> 1", "<artist> 2", "<artist> 3". */
const songs = (artist: string) =>
  [1, 2, 3].map((n) => ({ title: `${artist} ${n}`, artist }));

function fakeLastfm(similar: Record<string, string[]>) {
  return {
    similarArtists: vi.fn(async (a: string) =>
      (similar[a] ?? []).map((name, i) => ({ name, match: 1 - i * 0.01 })),
    ),
    topTracks: vi.fn(async (a: string) => songs(a)),
  } satisfies LastfmClient;
}

function fakeDeezer(related: Record<string, string[]>) {
  const ids = new Map<string, number>();
  const names = new Map<number, string>();
  const idOf = (name: string) => {
    if (!ids.has(name)) {
      ids.set(name, ids.size + 1);
      names.set(ids.size, name);
    }
    return ids.get(name)!;
  };
  return {
    searchArtist: vi.fn(async (name: string) => ({ id: idOf(name), name })),
    related: vi.fn(async (id: number) =>
      (related[names.get(id)!] ?? []).map((n) => ({ id: idOf(n), name: n })),
    ),
    topTracks: vi.fn(async (id: number) => songs(names.get(id)!)),
  } satisfies DeezerClient;
}

const fakeSpotify = () => ({
  searchTracks: vi.fn(async (title: string, artist: string) => [
    {
      id: `${artist}:${title}`,
      name: title,
      uri: `spotify:track:${artist}:${title}`,
      artists: [{ id: `sp-${artist}`, name: artist }],
    },
  ]),
});

function input(overrides: Partial<RecommendInput> = {}): RecommendInput {
  return {
    seeds: [
      { name: "Seed1", plays: 10 },
      { name: "Seed2", plays: 5 },
    ],
    known: new Set(),
    ignored: { ids: new Set(), names: new Set() },
    played: { ids: new Set(), keys: new Set() },
    limit: 6,
    ...overrides,
  };
}

const many = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe("recommendTracks", () => {
  it("blends both sources and returns up to the limit", async () => {
    const lastfm = fakeLastfm({ Seed1: many("L", 5), Seed2: many("B", 5) });
    const deezer = fakeDeezer({ Seed1: many("D", 5), Seed2: many("B", 5) });
    const tracks = await recommendTracks(input(), {
      lastfm,
      deezer,
      spotify: fakeSpotify(),
      random: seeded(1),
      pause: async () => {},
      blocked: () => false,
    });
    expect(tracks).toHaveLength(6);
    for (const t of tracks) {
      expect(t.source).toBe("recommendation");
      expect(t.artistId).toBe(`sp-${t.artistName}`);
    }
    expect(lastfm.similarArtists).toHaveBeenCalledWith("Seed1");
    expect(deezer.searchArtist).toHaveBeenCalledWith("Seed2");
  });

  it("takes at most 2 tracks per artist", async () => {
    const tracks = await recommendTracks(input({ limit: 20 }), {
      lastfm: fakeLastfm({ Seed1: ["X", "Y"] }),
      deezer: null,
      spotify: fakeSpotify(),
      random: seeded(2),
      pause: async () => {},
      blocked: () => false,
    });
    expect(tracks.filter((t) => t.artistName === "X")).toHaveLength(2);
    expect(tracks.filter((t) => t.artistName === "Y")).toHaveLength(2);
  });

  it("works with only Deezer", async () => {
    const tracks = await recommendTracks(input(), {
      lastfm: null,
      deezer: fakeDeezer({ Seed1: many("D", 5) }),
      spotify: fakeSpotify(),
      random: seeded(3),
      pause: async () => {},
      blocked: () => false,
    });
    expect(tracks.length).toBeGreaterThan(0);
  });

  it("works with only Last.fm", async () => {
    const tracks = await recommendTracks(input(), {
      lastfm: fakeLastfm({ Seed1: many("L", 5) }),
      deezer: null,
      spotify: fakeSpotify(),
      random: seeded(3),
      pause: async () => {},
      blocked: () => false,
    });
    expect(tracks.length).toBeGreaterThan(0);
  });

  it("still yields tracks when one source throws", async () => {
    const lastfm = fakeLastfm({});
    lastfm.similarArtists.mockRejectedValue(new Error("boom"));
    lastfm.topTracks.mockRejectedValue(new LastfmError(29, "Rate limit"));
    const tracks = await recommendTracks(input(), {
      lastfm,
      deezer: fakeDeezer({ Seed1: many("D", 5) }),
      spotify: fakeSpotify(),
      random: seeded(4),
      pause: async () => {},
      blocked: () => false,
    });
    expect(tracks.length).toBeGreaterThan(0);
  });

  it("skips known, ignored and played", async () => {
    const tracks = await recommendTracks(
      input({
        limit: 50,
        known: new Set([artistKey("Known")]),
        ignored: {
          ids: new Set(["sp-IgnoredById"]),
          names: new Set([artistKey("Ignored")]),
        },
        played: { ids: new Set(), keys: new Set([trackKey("Ok", "Ok 1")]) },
      }),
      {
        lastfm: fakeLastfm({
          Seed1: ["Known", "Ignored", "IgnoredById", "Ok"],
        }),
        deezer: null,
        spotify: fakeSpotify(),
        random: seeded(5),
        pause: async () => {},
        blocked: () => false,
      },
    );
    expect(tracks.map((t) => t.title).sort()).toEqual(["Ok 2", "Ok 3"]);
  });

  it("gives a different selection for a different random source", async () => {
    const run = (seed: number) =>
      recommendTracks(input({ limit: 4 }), {
        lastfm: fakeLastfm({ Seed1: many("L", 30) }),
        deezer: null,
        spotify: fakeSpotify(),
        random: seeded(seed),
        pause: async () => {},
        blocked: () => false,
      });
    const a = (await run(10)).map((t) => t.id);
    const b = (await run(99)).map((t) => t.id);
    expect(a).not.toEqual(b);
  });

  it("makes no calls without seeds", async () => {
    const lastfm = fakeLastfm({ Seed1: ["X"] });
    const deezer = fakeDeezer({ Seed1: ["X"] });
    const spotify = fakeSpotify();
    expect(
      await recommendTracks(input({ seeds: [] }), {
        lastfm,
        deezer,
        spotify,
        random: seeded(6),
        pause: async () => {},
        blocked: () => false,
      }),
    ).toEqual([]);
    expect(lastfm.similarArtists).not.toHaveBeenCalled();
    expect(deezer.searchArtist).not.toHaveBeenCalled();
    expect(spotify.searchTracks).not.toHaveBeenCalled();
  });
  it("waits between two Spotify searches, but not before the first", async () => {
    const lastfm = fakeLastfm({ Seed1: many("L", 5), Seed2: many("B", 5) });
    const spotify = fakeSpotify();
    const pause = vi.fn(async () => {});
    const tracks = await recommendTracks(input(), {
      lastfm,
      deezer: null,
      spotify,
      random: seeded(7),
      pause,
      blocked: () => false,
    });
    expect(tracks.length).toBeGreaterThan(1);
    expect(spotify.searchTracks.mock.calls.length).toBeGreaterThan(1);
    expect(pause).toHaveBeenCalledTimes(
      spotify.searchTracks.mock.calls.length - 1,
    );
  });

  it("stops searching while a 429 blocks Spotify", async () => {
    const lastfm = fakeLastfm({ Seed1: many("L", 5), Seed2: many("B", 5) });
    const spotify = fakeSpotify();
    expect(
      await recommendTracks(input(), {
        lastfm,
        deezer: null,
        spotify,
        random: seeded(8),
        pause: async () => {},
        blocked: () => true,
      }),
    ).toEqual([]);
    expect(spotify.searchTracks).not.toHaveBeenCalled();
  });

  it("stops at the first search once a block starts mid-build", async () => {
    const lastfm = fakeLastfm({ Seed1: many("L", 5), Seed2: many("B", 5) });
    const spotify = fakeSpotify();
    let blocked = false;
    const tracks = await recommendTracks(input(), {
      lastfm,
      deezer: null,
      spotify,
      random: seeded(9),
      pause: async () => {
        blocked = true;
      },
      blocked: () => blocked,
    });
    expect(spotify.searchTracks).toHaveBeenCalledTimes(1);
    expect(tracks.length).toBeLessThanOrEqual(1);
  });
});
