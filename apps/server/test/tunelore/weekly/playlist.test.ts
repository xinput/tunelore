import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { getSettings } from "../../../src/tunelore/settings";
import {
  weeklyDescription,
  writeWeeklyPlaylist,
} from "../../../src/tunelore/weekly/playlist";
import type {
  WeeklySource,
  WeeklyTrack,
} from "../../../src/tunelore/weekly/types";
import { useMemoryMongo } from "../helpers";

useMemoryMongo();

const NOW = new Date(2026, 9, 9, 6, 15); // Friday

function tracks(source: WeeklySource, n: number): WeeklyTrack[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${source}-${i}`,
    uri: `spotify:track:${source}-${i}`,
    artistName: "A",
    title: `${source} ${i}`,
    source,
  }));
}

function fakeSpotify(existing: string[] = []) {
  return {
    playlists: vi.fn(async () =>
      existing.map((id) => ({ id, name: "x", owner: { id: "me" } })),
    ),
    createPrivatePlaylist: vi.fn(async () => "new-id"),
    replacePlaylist: vi.fn(async () => {}),
    setPlaylistDescription: vi.fn(async () => {}),
  };
}

describe("weeklyDescription", () => {
  it("counts the sections", () => {
    const list = [
      ...tracks("release", 12),
      ...tracks("top", 20),
      ...tracks("recommendation", 10),
      ...tracks("fallback", 8),
    ];
    expect(weeklyDescription(list, NOW)).toBe(
      "Updated Fri 9 Oct · 12 new · 20 top · 18 for you",
    );
  });
});

describe("writeWeeklyPlaylist", () => {
  const list = tracks("top", 3);

  it("creates a private playlist on first build and stores its id", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify();
    expect(await writeWeeklyPlaylist(userId, spotify, list, null, NOW)).toBe(
      "new-id",
    );
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledWith(
      "Tunelore Weekly",
    );
    expect((await getSettings(userId)).weekly.playlistId).toBe("new-id");
  });

  it("reuses the stored playlist when it is still in /me/playlists", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify(["other", "pl1"]);
    expect(await writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW)).toBe(
      "pl1",
    );
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
  });

  it("recreates the playlist when the stored id is gone", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify(["other"]);
    expect(await writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW)).toBe(
      "new-id",
    );
    expect((await getSettings(userId)).weekly.playlistId).toBe("new-id");
  });

  it("replaces tracks with the given uris in order, then sets the description", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify(["pl1"]);
    await writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW);
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("pl1", [
      "spotify:track:top-0",
      "spotify:track:top-1",
      "spotify:track:top-2",
    ]);
    expect(spotify.setPlaylistDescription).toHaveBeenCalledWith(
      "pl1",
      "Updated Fri 9 Oct · 0 new · 3 top · 0 for you",
    );
    expect(spotify.replacePlaylist.mock.invocationCallOrder[0]).toBeLessThan(
      spotify.setPlaylistDescription.mock.invocationCallOrder[0]!,
    );
  });

  it("throws without storing lastBuiltAt when replacePlaylist fails", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify(["pl1"]);
    spotify.replacePlaylist.mockRejectedValueOnce(new Error("403"));
    await expect(
      writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW),
    ).rejects.toThrow("403");
    expect((await getSettings(userId)).weekly.lastBuiltAt).toBeNull();
    expect(spotify.setPlaylistDescription).not.toHaveBeenCalled();
  });

  it("throws on zero tracks without touching Spotify", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify(["pl1"]);
    await expect(
      writeWeeklyPlaylist(userId, spotify, [], "pl1", NOW),
    ).rejects.toThrow();
    expect(spotify.playlists).not.toHaveBeenCalled();
    expect(spotify.replacePlaylist).not.toHaveBeenCalled();
  });
});
