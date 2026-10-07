import { describe, expect, it } from "vitest";

import {
  ignoredIdSet,
  recommendedRows,
  searchableQuery,
  spotifyArtistUrl,
} from "./recommended";

const list = Array.from({ length: 12 }, (_, i) => ({
  artistId: `a${i}`,
  artistName: `Artist ${i}`,
}));

describe("recommendedRows", () => {
  it("drops ignored artists and keeps every other row in order", () => {
    const rows = recommendedRows(list, new Set(["a1"]));
    expect(rows).toHaveLength(11);
    expect(rows[0]!.artistId).toBe("a0");
    expect(rows[1]!.artistId).toBe("a2");
  });

  it("handles an empty list", () => {
    expect(recommendedRows([], new Set())).toEqual([]);
  });
});

describe("searchableQuery", () => {
  it("trims and needs at least 2 characters", () => {
    expect(searchableQuery("  ca ")).toBe("ca");
    expect(searchableQuery(" c ")).toBeNull();
    expect(searchableQuery("")).toBeNull();
  });

  it("cuts the query at 100 characters", () => {
    expect(searchableQuery("x".repeat(150))).toHaveLength(100);
  });
});

describe("ignoredIdSet", () => {
  it("merges the loaded list with artists ignored on this page", () => {
    const set = ignoredIdSet(
      [{ artistId: "a", artistName: "A", at: "", inLibrary: true }],
      new Set(["b"]),
    );
    expect([...set].sort()).toEqual(["a", "b"]);
  });

  it("still hides artists ignored on this page when the list is not loaded", () => {
    expect([...ignoredIdSet(null, new Set(["b"]))]).toEqual(["b"]);
  });
});

describe("spotifyArtistUrl", () => {
  it("links to the artist on Spotify", () => {
    expect(spotifyArtistUrl("4NHQ")).toBe(
      "https://open.spotify.com/artist/4NHQ",
    );
  });
});
