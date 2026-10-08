import { describe, expect, it } from "vitest";

import { readHandoff } from "./handoff";

const URL_ = "https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy";

describe("readHandoff", () => {
  it("reads a Spotify url and title", () => {
    const params = new URLSearchParams({ spotify: URL_, title: "New Album" });
    expect(readHandoff(params)).toEqual({ url: URL_, title: "New Album" });
  });

  it("falls back to a generic title", () => {
    const params = new URLSearchParams({ spotify: URL_ });
    expect(readHandoff(params)).toEqual({ url: URL_, title: "New release" });
  });

  it("returns null without the parameter", () => {
    expect(readHandoff(new URLSearchParams())).toBeNull();
  });

  it.each([
    "https://evil.test/album/1",
    "https://open.spotify.com.evil.test/album/1",
    "http://open.spotify.com/album/1",
    "javascript:alert(1)",
    "spotify:album:1",
  ])("rejects %s", (url) => {
    expect(readHandoff(new URLSearchParams({ spotify: url }))).toBeNull();
  });
});
