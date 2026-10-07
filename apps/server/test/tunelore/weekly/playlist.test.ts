import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { HttpError } from "../../../src/tools/apis/queueHttpClient";
import { SpotifyAPI } from "../../../src/tools/apis/spotifyApi";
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

const notFound = () =>
  new HttpError({ status: 404, statusText: "Not Found", body: "" });

function fakeSpotify() {
  return {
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

  it("reuses the stored playlist without looking it up", async () => {
    // /me/playlists hides private playlists without playlist-read-private,
    // so a lookup there made every build create a new playlist.
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify();
    expect(await writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW)).toBe(
      "pl1",
    );
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
    expect(spotify.replacePlaylist).toHaveBeenCalledWith(
      "pl1",
      expect.any(Array),
    );
  });

  it("recreates the playlist when Spotify answers 404 for the stored id", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(notFound());
    expect(await writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW)).toBe(
      "new-id",
    );
    expect(spotify.replacePlaylist).toHaveBeenLastCalledWith(
      "new-id",
      expect.any(Array),
    );
    expect((await getSettings(userId)).weekly.playlistId).toBe("new-id");
  });

  it("replaces tracks with the given uris in order, then sets the description", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify();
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
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(new Error("403"));
    await expect(
      writeWeeklyPlaylist(userId, spotify, list, "pl1", NOW),
    ).rejects.toThrow("403");
    expect((await getSettings(userId)).weekly.lastBuiltAt).toBeNull();
    expect(spotify.setPlaylistDescription).not.toHaveBeenCalled();
  });

  it("throws on zero tracks without touching Spotify", async () => {
    const userId = new Types.ObjectId();
    const spotify = fakeSpotify();
    await expect(
      writeWeeklyPlaylist(userId, spotify, [], "pl1", NOW),
    ).rejects.toThrow();
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
    expect(spotify.replacePlaylist).not.toHaveBeenCalled();
  });
});

describe("SpotifyAPI playlist writes", () => {
  // Spotify removed /playlists/{id}/tracks in February 2026.
  it("replaces and adds playlist items through /items", async () => {
    const put = vi.fn(async () => ({ data: null }));
    const post = vi.fn(async () => ({ data: null }));
    vi.spyOn(
      SpotifyAPI.prototype as unknown as { checkToken: () => unknown },
      "checkToken",
    ).mockResolvedValue({ put, post });
    const api = new SpotifyAPI("u");
    await api.replacePlaylist("pl1", ["spotify:track:t1"]);
    await api.addToPlaylist("pl1", ["t2"]);
    expect(put).toHaveBeenCalledWith("/playlists/pl1/items", {
      data: { uris: ["spotify:track:t1"] },
    });
    expect(post).toHaveBeenCalledWith("/playlists/pl1/items", {
      data: { uris: ["spotify:track:t2"] },
    });
  });
});

describe("SpotifyAPI.searchArtists", () => {
  it("searches artists and keeps id, name and the smallest image", async () => {
    const get = vi.fn(async () => ({
      data: {
        artists: {
          items: [
            {
              id: "a1",
              name: "Caliban",
              images: [
                { url: "big", width: 640 },
                { url: "small", width: 160 },
              ],
            },
            { id: "a2", name: "Caliban Tribute", images: [] },
          ],
        },
      },
    }));
    vi.spyOn(
      SpotifyAPI.prototype as unknown as { checkToken: () => unknown },
      "checkToken",
    ).mockResolvedValue({ get });
    const found = await new SpotifyAPI("u").searchArtists("Caliban & co");
    expect(get).toHaveBeenCalledWith(
      `/search?q=${encodeURIComponent("Caliban & co")}&type=artist&limit=5`,
    );
    expect(found).toEqual([
      { id: "a1", name: "Caliban", image: "small" },
      { id: "a2", name: "Caliban Tribute", image: null },
    ]);
  });
});
