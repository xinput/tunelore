import { describe, expect, it } from "vitest";

import { isNewRelease, reasonLine, spotifyLink } from "./releaseLines";

describe("reasonLine", () => {
  it("says why a release is listed", () => {
    expect(reasonLine({ followed: true, plays: 0 })).toBe("You follow them");
    expect(reasonLine({ followed: false, plays: 120 })).toBe(
      "You played them 120×",
    );
    expect(reasonLine({ followed: true, plays: 3 })).toBe(
      "You follow them · 3 plays",
    );
    expect(reasonLine({ followed: false, plays: 0 })).toBeNull();
  });
});

describe("isNewRelease", () => {
  const now = new Date("2026-11-01T09:00:00Z");
  it("marks releases Tunelore found in the last 7 days", () => {
    expect(isNewRelease({ firstSeenAt: "2026-10-28T06:00:00Z" }, now)).toBe(
      true,
    );
    expect(isNewRelease({ firstSeenAt: "2026-10-20T06:00:00Z" }, now)).toBe(
      false,
    );
  });
});

describe("spotifyLink", () => {
  it("keeps the open.spotify.com url so iOS hands it to the Spotify app", () => {
    expect(spotifyLink("https://open.spotify.com/album/1")).toEqual({
      href: "https://open.spotify.com/album/1",
      target: "_blank",
      rel: "noreferrer",
    });
  });
});
