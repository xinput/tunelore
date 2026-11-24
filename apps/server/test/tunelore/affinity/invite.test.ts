import { describe, expect, it } from "vitest";

import {
  INVITE_TTL_MS,
  inviteExpired,
  parseInviteUrl,
} from "../../../src/tunelore/affinity/invite";

describe("parseInviteUrl", () => {
  it("accepts an open.spotify.com link for the same playlist", () => {
    expect(
      parseInviteUrl(
        " https://open.spotify.com/playlist/abc123?si=x&pt=tok ",
        "abc123",
      ),
    ).toBe("https://open.spotify.com/playlist/abc123?si=x&pt=tok");
    expect(
      parseInviteUrl(
        "https://open.spotify.com/intl-de/playlist/abc123",
        "abc123",
      ),
    ).toBe("https://open.spotify.com/intl-de/playlist/abc123");
  });

  it("accepts short share links", () => {
    expect(parseInviteUrl("https://spotify.link/AbCdEf", "abc123")).toBe(
      "https://spotify.link/AbCdEf",
    );
  });

  it.each([
    ["https://open.spotify.com/playlist/other", "abc123"],
    ["https://open.spotify.com/album/abc123", "abc123"],
    ["https://open.spotify.com/playlist/abc123", null],
    ["http://open.spotify.com/playlist/abc123", "abc123"],
    ["https://evil.example/playlist/abc123", "abc123"],
    ["https://user:pw@open.spotify.com/playlist/abc123", "abc123"],
    ["https://spotify.link/", "abc123"],
    ["javascript:alert(1)", "abc123"],
    ["not a url", "abc123"],
  ])("rejects %s", (raw, playlistId) => {
    expect(parseInviteUrl(raw, playlistId)).toBeNull();
  });
});

describe("inviteExpired", () => {
  const now = new Date(2026, 10, 24, 12);
  it("expires after 7 days or when never set", () => {
    expect(inviteExpired(null, now)).toBe(true);
    expect(
      inviteExpired(new Date(now.getTime() - INVITE_TTL_MS + 1), now),
    ).toBe(false);
    expect(inviteExpired(new Date(now.getTime() - INVITE_TTL_MS), now)).toBe(
      true,
    );
  });
});
