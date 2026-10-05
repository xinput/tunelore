import { describe, expect, it } from "vitest";

import { spotifyPlaylistUrl, weeklyCapsError } from "./weekly";

describe("weeklyCapsError", () => {
  it("flags caps above the total", () => {
    expect(weeklyCapsError({ total: 30, releasesCap: 15, topCap: 20 })).toBe(
      "New releases and top tracks together exceed the total",
    );
  });

  it("accepts caps that fit the total", () => {
    expect(
      weeklyCapsError({ total: 50, releasesCap: 15, topCap: 20 }),
    ).toBeNull();
    expect(
      weeklyCapsError({ total: 35, releasesCap: 15, topCap: 20 }),
    ).toBeNull();
  });
});

describe("spotifyPlaylistUrl", () => {
  it("builds the Spotify playlist url", () => {
    expect(spotifyPlaylistUrl("abc")).toBe(
      "https://open.spotify.com/playlist/abc",
    );
  });
});
