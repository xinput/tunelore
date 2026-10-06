import { describe, expect, it } from "vitest";

import { ignoredIdSet, recommendedRows, spotifyArtistUrl } from "./recommended";

const list = Array.from({ length: 12 }, (_, i) => ({
  artistId: `a${i}`,
  artistName: `Artist ${i}`,
}));

describe("recommendedRows", () => {
  it("drops ignored artists and caps at 10 rows", () => {
    const { rows, hiddenCount } = recommendedRows(list, new Set(["a1"]), false);
    expect(rows).toHaveLength(10);
    expect(rows[0]!.artistId).toBe("a0");
    expect(rows[1]!.artistId).toBe("a2");
    expect(hiddenCount).toBe(1);
  });

  it("shows every row with showAll", () => {
    const { rows, hiddenCount } = recommendedRows(list, new Set(["a1"]), true);
    expect(rows).toHaveLength(11);
    expect(hiddenCount).toBe(0);
  });

  it("handles an empty list", () => {
    expect(recommendedRows([], new Set(), false)).toEqual({
      rows: [],
      hiddenCount: 0,
    });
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
