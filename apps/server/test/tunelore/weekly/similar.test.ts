import { describe, expect, it } from "vitest";

import { artistKey } from "../../../src/tunelore/weekly/normalize";
import {
  blendArtists,
  deezerSim,
  weightedSample,
  type SimilarList,
} from "../../../src/tunelore/weekly/similar";

/** Deterministic random numbers in [0, 1). */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

const lastfm = (seed: string, artists: [string, number][]): SimilarList => ({
  seed,
  source: "lastfm",
  artists: artists.map(([name, sim]) => ({ name, sim })),
});
const deezer = (
  seed: string,
  artists: [string, number, number][],
): SimilarList => ({
  seed,
  source: "deezer",
  artists: artists.map(([name, sim, deezerId]) => ({ name, sim, deezerId })),
});

describe("deezerSim", () => {
  it("scores by rank", () => {
    expect(deezerSim(0, 20)).toBe(1);
    expect(deezerSim(19, 20)).toBeCloseTo(0.05);
  });
});

describe("blendArtists", () => {
  it("weights by seed plays", () => {
    const result = blendArtists({
      seeds: [
        { name: "A", plays: 10 },
        { name: "B", plays: 5 },
      ],
      lists: [lastfm("A", [["X", 1]]), lastfm("B", [["Y", 1]])],
      exclude: new Set(),
    });
    expect(result.map((c) => [c.name, c.score])).toEqual([
      ["X", 1],
      ["Y", 0.5],
    ]);
  });

  it("gives a 1.5x bonus when both sources name an artist", () => {
    const result = blendArtists({
      seeds: [{ name: "A", plays: 10 }],
      lists: [
        lastfm("A", [
          ["X", 0.4],
          ["Solo", 0.9],
        ]),
        deezer("A", [["X", 0.6, 7]]),
      ],
      exclude: new Set(),
    });
    const byName = new Map(result.map((c) => [c.name, c]));
    expect(byName.get("X")!.score).toBeCloseTo(1.5);
    expect(byName.get("X")!.deezerId).toBe(7);
    expect(byName.get("Solo")!.score).toBeCloseTo(0.9);
    expect(byName.get("Solo")!.deezerId).toBeNull();
  });

  it("merges spellings across sources", () => {
    const result = blendArtists({
      seeds: [{ name: "A", plays: 1 }],
      lists: [
        lastfm("A", [["Of Mice & Men", 1]]),
        deezer("A", [["Of Mice and Men", 1, 7]]),
      ],
      exclude: new Set(),
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      name: "Of Mice & Men",
      deezerId: 7,
      score: 3,
    });
  });

  it("drops seeds and excluded artists", () => {
    const result = blendArtists({
      seeds: [{ name: "A", plays: 1 }],
      lists: [
        lastfm("A", [
          ["a", 1],
          ["K", 1],
          ["Z", 1],
        ]),
      ],
      exclude: new Set([artistKey("K")]),
    });
    expect(result.map((c) => c.name)).toEqual(["Z"]);
  });
});

describe("weightedSample", () => {
  const w = (x: { w: number }) => x.w;

  it("returns n distinct items", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: i, w: 1 }));
    const picked = weightedSample(items, w, 4, seeded(1));
    expect(picked).toHaveLength(4);
    expect(new Set(picked.map((p) => p.id)).size).toBe(4);
  });

  it("returns all positive-weight items when n is larger", () => {
    const items = [
      { id: 1, w: 1 },
      { id: 2, w: 0 },
      { id: 3, w: 2 },
    ];
    expect(
      weightedSample(items, w, 10, seeded(1))
        .map((p) => p.id)
        .sort(),
    ).toEqual([1, 3]);
  });

  it("is deterministic for the same random source", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: i, w: i + 1 }));
    expect(weightedSample(items, w, 3, seeded(42))).toEqual(
      weightedSample(items, w, 3, seeded(42)),
    );
  });

  it("favours heavy items", () => {
    const items = [
      { id: "heavy", w: 10 },
      { id: "light", w: 1 },
    ];
    const random = seeded(7);
    let heavy = 0;
    for (let i = 0; i < 2000; i++) {
      if (weightedSample(items, w, 1, random)[0]!.id === "heavy") heavy++;
    }
    expect(heavy / 2000).toBeGreaterThan(0.8);
  });
});
