import { describe, expect, it, vi } from "vitest";

import { HttpError } from "../../../src/tools/apis/queueHttpClient";
import { logger } from "../../../src/tools/logger";
import {
  type StoredPlaylistOptions,
  type StoredPlaylistState,
  writeStoredPlaylist,
} from "../../../src/tunelore/playlists/stored";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

const httpError = (status: number) =>
  new HttpError({ status, statusText: "x", body: "" });

function fakeSpotify() {
  return {
    createPrivatePlaylist: vi.fn(async () => "new-id"),
    replacePlaylist: vi.fn(async (_id: string, _uris: string[]) => {}),
    addTracksToPlaylist: vi.fn(async (_id: string, _uris: string[]) => {}),
    setPlaylistDetails: vi.fn(async () => {}),
    setPlaylistCover: vi.fn(async () => {}),
    saveToLibrary: vi.fn(async (_uris: string[]) => {}),
  };
}

const OPTS: StoredPlaylistOptions = {
  name: "Tunelore Top 2026",
  description: "D",
  coverBase64: "/9j/AAAA",
  coverVersion: 1,
  logTag: "wrapped",
};

const uris = (n: number) =>
  Array.from({ length: n }, (_, i) => `spotify:track:t${i}`);

function store(initial: StoredPlaylistState) {
  const patches: Partial<StoredPlaylistState>[] = [];
  const saveState = vi.fn(async (p: Partial<StoredPlaylistState>) => {
    patches.push(p);
  });
  return { state: initial, patches, saveState };
}

describe("writeStoredPlaylist", () => {
  it("creates a playlist when none is stored and saves the id before writing tracks", async () => {
    const s = store({ playlistId: null, coverVersion: null });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockImplementation(async () => {
      expect(s.patches[0]).toEqual({
        playlistId: "new-id",
        coverVersion: null,
      });
    });
    const id = await writeStoredPlaylist(
      s.state,
      s.saveState,
      spotify,
      uris(3),
      OPTS,
    );
    expect(id).toBe("new-id");
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledExactlyOnceWith(
      "Tunelore Top 2026",
    );
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("new-id", uris(3));
  });

  it("adds a new playlist to the library", async () => {
    const s = store({ playlistId: null, coverVersion: null });
    const spotify = fakeSpotify();
    await writeStoredPlaylist(s.state, s.saveState, spotify, uris(1), OPTS);
    expect(spotify.saveToLibrary).toHaveBeenCalledExactlyOnceWith([
      "spotify:playlist:new-id",
    ]);
  });

  it("recreates once on 404 for a stored id", async () => {
    const s = store({ playlistId: "gone", coverVersion: 1 });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(404));
    expect(
      await writeStoredPlaylist(s.state, s.saveState, spotify, uris(2), OPTS),
    ).toBe("new-id");
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
    expect(spotify.replacePlaylist).toHaveBeenLastCalledWith("new-id", uris(2));
    // A recreated playlist has no cover yet.
    expect(spotify.setPlaylistCover).toHaveBeenCalledWith("new-id", "/9j/AAAA");
  });

  it("rethrows other errors", async () => {
    const s = store({ playlistId: "pl1", coverVersion: 1 });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(500));
    await expect(
      writeStoredPlaylist(s.state, s.saveState, spotify, uris(2), OPTS),
    ).rejects.toBeInstanceOf(HttpError);
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
  });

  it("replaces 100 then appends the rest", async () => {
    const s = store({ playlistId: "pl1", coverVersion: 1 });
    const spotify = fakeSpotify();
    const list = uris(230);
    await writeStoredPlaylist(s.state, s.saveState, spotify, list, OPTS);
    expect(spotify.replacePlaylist).toHaveBeenCalledWith(
      "pl1",
      list.slice(0, 100),
    );
    expect(spotify.addTracksToPlaylist).toHaveBeenCalledWith(
      "pl1",
      list.slice(100),
    );
  });

  it("uploads the cover when the version differs and saves the version", async () => {
    const s = store({ playlistId: "pl1", coverVersion: null });
    const spotify = fakeSpotify();
    await writeStoredPlaylist(s.state, s.saveState, spotify, uris(1), OPTS);
    expect(spotify.setPlaylistCover).toHaveBeenCalledWith("pl1", "/9j/AAAA");
    expect(s.patches).toContainEqual({ coverVersion: 1 });
  });

  it("skips the cover when current", async () => {
    const s = store({ playlistId: "pl1", coverVersion: 1 });
    const spotify = fakeSpotify();
    await writeStoredPlaylist(s.state, s.saveState, spotify, uris(1), OPTS);
    expect(spotify.setPlaylistCover).not.toHaveBeenCalled();
  });

  it("logs a failed upload with the log tag", async () => {
    const s = store({ playlistId: "pl1", coverVersion: null });
    const spotify = fakeSpotify();
    spotify.setPlaylistCover.mockRejectedValueOnce(httpError(403));
    await expect(
      writeStoredPlaylist(s.state, s.saveState, spotify, uris(1), OPTS),
    ).resolves.toBe("pl1");
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("Tunelore wrapped"),
      expect.anything(),
    );
  });
});
