import { describe, expect, it } from "vitest";

import {
  affinityErrorMessage,
  affinitySummary,
  affinityKey,
  findStored,
  inviteHint,
  liveInvite,
  intervalBodyFromQuery,
  playlistNamePreview,
} from "./affinity";
import type { AffinityPlaylist } from "./types";

function playlist(
  id: string,
  userIds: string[],
  mine = true,
): AffinityPlaylist {
  return {
    id,
    playlistId: `pl-${id}`,
    name: "Tunelore A x B",
    owner: { id: userIds[0] ?? "", username: userIds[0] ?? "" },
    mine,
    invite: null,
    users: userIds.map((u) => ({ id: u, username: u })),
    interval: { type: "preset", name: "This month" },
    mode: "average",
    nb: 50,
    lastBuiltAt: null,
    lastTrackCount: 0,
  };
}

const httpError = (status: number, data: unknown = {}) => ({
  response: { status, data },
});

describe("affinityKey", () => {
  it("adds the owner, dedupes and sorts", () => {
    expect(affinityKey("b", ["c", "a", "b"])).toBe("a,b,c");
  });
});

describe("findStored", () => {
  const list = [playlist("1", ["a", "b"]), playlist("2", ["a", "b", "c"])];

  it("finds the playlist for the same users in any order", () => {
    expect(findStored(list, "a", ["b"])?.id).toBe("1");
    expect(findStored(list, "b", ["c", "a"])?.id).toBe("2");
  });

  it("prefers the viewer's own playlist over a shared one", () => {
    const theirs = playlist("3", ["a", "b"], false);
    const own = playlist("4", ["a", "b"]);
    expect(findStored([theirs, own], "a", ["b"])?.id).toBe("4");
    expect(findStored([theirs], "b", ["a"])?.id).toBe("3");
  });

  it("does not match a subset or superset", () => {
    expect(findStored(list, "a", ["d"])).toBeUndefined();
    expect(findStored(list, "a", [])).toBeUndefined();
  });
});

describe("intervalBodyFromQuery", () => {
  it("reads a preset name", () => {
    expect(
      intervalBodyFromQuery(new URLSearchParams("cname=This%20month"), "c"),
    ).toEqual({ type: "preset", name: "This month" });
  });

  it("reads custom dates", () => {
    const start = new Date("2026-03-01T00:00:00Z");
    const end = new Date("2026-04-01T00:00:00Z");
    const query = new URLSearchParams({
      ctype: "custom",
      cstart: start.toString(),
      cend: end.toString(),
    });
    expect(intervalBodyFromQuery(query, "c")).toEqual({
      type: "custom",
      start: start.toISOString(),
      end: end.toISOString(),
    });
  });

  it("falls back to Today like the Songs page", () => {
    expect(intervalBodyFromQuery(new URLSearchParams(""), "c")).toEqual({
      type: "preset",
      name: "Today",
    });
    expect(
      intervalBodyFromQuery(new URLSearchParams("cname=Forever"), "c"),
    ).toEqual({ type: "preset", name: "Today" });
  });
});

describe("affinityErrorMessage", () => {
  it("maps known answers to copy", () => {
    expect(affinityErrorMessage(httpError(422))).toBe(
      "No shared songs in this period",
    );
    expect(affinityErrorMessage(httpError(409))).toBe(
      "This playlist is already updating",
    );
    expect(affinityErrorMessage(httpError(400, { spotifyStatus: 403 }))).toBe(
      "Spotify refused the change. Try Settings → Account → Log in again.",
    );
  });

  it("falls back for anything else", () => {
    expect(affinityErrorMessage(new Error("boom"))).toBe(
      "Could not update the playlist",
    );
    expect(affinityErrorMessage(httpError(400, { spotifyStatus: 500 }))).toBe(
      "Could not update the playlist",
    );
  });
});

describe("playlistNamePreview", () => {
  it("puts the owner first and sorts the others", () => {
    expect(playlistNamePreview("Alex", ["cleo", "Ben"])).toBe(
      "Tunelore Alex x Ben x cleo",
    );
  });

  it("shortens five or more users", () => {
    expect(playlistNamePreview("A", ["B", "C", "D", "E"])).toBe(
      "Tunelore A x B +3",
    );
  });
});

describe("affinitySummary", () => {
  it("shows mode and preset", () => {
    expect(
      affinitySummary("minima", { type: "preset", name: "This year" }),
    ).toBe("In common · This year");
  });

  it("names rolling presets by their days", () => {
    expect(
      affinitySummary("average", { type: "preset", name: "This month" }),
    ).toBe("Average · Last 30 days");
  });

  it("shows custom dates", () => {
    expect(
      affinitySummary("average", {
        type: "custom",
        start: "2026-03-12T12:00:00.000Z",
        end: "2026-04-04T12:00:00.000Z",
      }),
    ).toBe("Average · 12 Mar – 4 Apr 2026");
  });
});

describe("invite hints", () => {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const url = "https://spotify.link/x";
  const at = "2026-11-20T10:00:00.000Z";

  it("tells the creator to paste, renew or when the link expires", () => {
    const p = playlist("1", ["a", "b"]);
    expect(inviteHint(p, day)).toBe(
      "Paste a Spotify invite link so the others can join",
    );
    const live = { ...p, invite: { url, setAt: at, expired: false } };
    expect(liveInvite(live)).toBe(url);
    expect(inviteHint(live, day)).toBe(
      "Invite link shared · expires 2026-11-27",
    );
    const old = { ...p, invite: { url, setAt: at, expired: true } };
    expect(liveInvite(old)).toBeNull();
    expect(inviteHint(old, day)).toBe("Invite link expired: paste a new one");
  });

  it("tells members to join or to ask the creator", () => {
    const p = playlist("1", ["a", "b"], false);
    expect(inviteHint(p, day)).toBe("Ask a for a Spotify invite to open it");
    expect(
      inviteHint({ ...p, invite: { url, setAt: at, expired: false } }, day),
    ).toBe("Join to see it in Spotify");
    expect(
      inviteHint({ ...p, invite: { url, setAt: at, expired: true } }, day),
    ).toBe("a's invite link expired: ask for a new one");
  });
});
