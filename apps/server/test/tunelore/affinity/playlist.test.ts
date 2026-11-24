import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { CollaborativeMode } from "../../../src/database/queries/collaborative";
import { HttpError } from "../../../src/tools/apis/queueHttpClient";
import { logger } from "../../../src/tools/logger";
import {
  AFFINITY_COVER_VERSION,
  writeAffinityPlaylist,
} from "../../../src/tunelore/affinity/playlist";
import {
  findAffinityById,
  setAffinityState,
  upsertAffinitySettings,
} from "../../../src/tunelore/affinity/store";
import type { AffinityPlaylist } from "../../../src/tunelore/models";
import { useMemoryMongo } from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

const httpError = (status: number) =>
  new HttpError({ status, statusText: "x", body: "" });

function fakeSpotify() {
  return {
    createPrivatePlaylist: vi.fn(async () => "new-id"),
    replacePlaylist: vi.fn(async () => {}),
    addTracksToPlaylist: vi.fn(async () => {}),
    setPlaylistDetails: vi.fn(async () => {}),
    setPlaylistCover: vi.fn(async () => {}),
    saveToLibrary: vi.fn(async (_uris: string[]) => {}),
  };
}

const uris = (n: number) =>
  Array.from({ length: n }, (_, i) => `spotify:track:t${i}`);

async function makeDoc(
  state: Partial<AffinityPlaylist> = {},
): Promise<AffinityPlaylist> {
  const owner = new Types.ObjectId();
  const doc = await upsertAffinitySettings(owner, {
    userIds: [owner],
    key: owner.toString(),
    name: "N",
    interval: { type: "preset", name: "This month" },
    mode: CollaborativeMode.AVERAGE,
    nb: 50,
  });
  await setAffinityState(doc._id, state);
  return (await findAffinityById(owner, doc._id.toString()))!;
}

const reload = (doc: AffinityPlaylist) =>
  findAffinityById(doc.ownerId, doc._id.toString());

describe("writeAffinityPlaylist", () => {
  it("creates a private playlist when none is stored and stores its id first", async () => {
    const doc = await makeDoc();
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockImplementation(async () => {
      expect((await reload(doc))?.playlistId).toBe("new-id");
    });
    const id = await writeAffinityPlaylist(doc, spotify, uris(3), "N", "D");
    expect(id).toBe("new-id");
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledExactlyOnceWith("N");
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("new-id", uris(3));
  });

  it("reuses the stored playlist", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    expect(await writeAffinityPlaylist(doc, spotify, uris(3), "N", "D")).toBe(
      "pl1",
    );
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("pl1", uris(3));
  });

  it("recreates the playlist once when Spotify answers 404 for the stored id", async () => {
    const doc = await makeDoc({ playlistId: "gone" });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(404));
    expect(await writeAffinityPlaylist(doc, spotify, uris(2), "N", "D")).toBe(
      "new-id",
    );
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
    expect(spotify.replacePlaylist).toHaveBeenLastCalledWith("new-id", uris(2));
    expect((await reload(doc))?.playlistId).toBe("new-id");
  });

  it("drops the invite link when the playlist is recreated, keeps it otherwise", async () => {
    const invite = {
      inviteUrl: "https://spotify.link/x",
      inviteSetAt: new Date(),
    };
    const kept = await makeDoc({ playlistId: "pl1", ...invite });
    await writeAffinityPlaylist(kept, fakeSpotify(), uris(1), "N", "D");
    expect((await reload(kept))?.inviteUrl).toBe("https://spotify.link/x");

    const gone = await makeDoc({ playlistId: "gone", ...invite });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(404));
    await writeAffinityPlaylist(gone, spotify, uris(1), "N", "D");
    expect(await reload(gone)).toMatchObject({
      playlistId: "new-id",
      inviteUrl: null,
      inviteSetAt: null,
    });
  });

  it("rethrows other Spotify errors without creating a playlist", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(500));
    await expect(
      writeAffinityPlaylist(doc, spotify, uris(2), "N", "D"),
    ).rejects.toBeInstanceOf(HttpError);
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
  });

  it("replaces with the first 100 tracks and appends the rest", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    const list = uris(230);
    await writeAffinityPlaylist(doc, spotify, list, "N", "D");
    expect(spotify.replacePlaylist).toHaveBeenCalledWith(
      "pl1",
      list.slice(0, 100),
    );
    expect(spotify.addTracksToPlaylist).toHaveBeenCalledWith(
      "pl1",
      list.slice(100),
    );
  });

  it("does not append when 100 tracks or fewer", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    await writeAffinityPlaylist(doc, spotify, uris(100), "N", "D");
    expect(spotify.addTracksToPlaylist).not.toHaveBeenCalled();
  });

  it("sets name and description after the tracks", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    await writeAffinityPlaylist(doc, spotify, uris(1), "Tunelore A x B", "D");
    // Collaborative (and so private) so members can join through a Spotify
    // invite link; set on every write so older playlists switch too.
    expect(spotify.setPlaylistDetails).toHaveBeenCalledWith("pl1", {
      name: "Tunelore A x B",
      description: "D",
      public: false,
      collaborative: true,
    });
    expect(spotify.replacePlaylist.mock.invocationCallOrder[0]!).toBeLessThan(
      spotify.setPlaylistDetails.mock.invocationCallOrder[0]!,
    );
  });
});

describe("affinity playlist library", () => {
  it("adds a new playlist to the owner's library", async () => {
    const doc = await makeDoc();
    const spotify = fakeSpotify();
    await writeAffinityPlaylist(doc, spotify, uris(1), "N", "D");
    expect(spotify.saveToLibrary).toHaveBeenCalledExactlyOnceWith([
      "spotify:playlist:new-id",
    ]);
  });

  it("adds the recreated playlist to the library after a 404", async () => {
    const doc = await makeDoc({ playlistId: "gone" });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(404));
    await writeAffinityPlaylist(doc, spotify, uris(1), "N", "D");
    expect(spotify.saveToLibrary).toHaveBeenCalledExactlyOnceWith([
      "spotify:playlist:new-id",
    ]);
  });

  it("does not touch the library for a stored playlist", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    await writeAffinityPlaylist(doc, spotify, uris(1), "N", "D");
    expect(spotify.saveToLibrary).not.toHaveBeenCalled();
  });

  it("logs a failed library save and still writes the tracks", async () => {
    const doc = await makeDoc();
    const spotify = fakeSpotify();
    spotify.saveToLibrary.mockRejectedValueOnce(httpError(403));
    await expect(
      writeAffinityPlaylist(doc, spotify, uris(1), "N", "D"),
    ).resolves.toBe("new-id");
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("new-id", uris(1));
    expect(logger.warn).toHaveBeenCalled();
  });
});

describe("affinity playlist cover", () => {
  it("uploads the cover when outdated and stores the version", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    await writeAffinityPlaylist(doc, spotify, uris(1), "N", "D");
    expect(spotify.setPlaylistCover).toHaveBeenCalledWith(
      "pl1",
      expect.stringMatching(/^\/9j\//),
    );
    expect((await reload(doc))?.coverVersion).toBe(AFFINITY_COVER_VERSION);
  });

  it("skips the upload when the cover is current", async () => {
    const doc = await makeDoc({
      playlistId: "pl1",
      coverVersion: AFFINITY_COVER_VERSION,
    });
    const spotify = fakeSpotify();
    await writeAffinityPlaylist(doc, spotify, uris(1), "N", "D");
    expect(spotify.setPlaylistCover).not.toHaveBeenCalled();
  });

  it("uploads again to a recreated playlist", async () => {
    const doc = await makeDoc({
      playlistId: "gone",
      coverVersion: AFFINITY_COVER_VERSION,
    });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(httpError(404));
    await writeAffinityPlaylist(doc, spotify, uris(1), "N", "D");
    expect(spotify.setPlaylistCover).toHaveBeenCalledWith(
      "new-id",
      expect.any(String),
    );
  });

  it("logs a failed upload and still resolves", async () => {
    const doc = await makeDoc({ playlistId: "pl1" });
    const spotify = fakeSpotify();
    spotify.setPlaylistCover.mockRejectedValueOnce(httpError(403));
    await expect(
      writeAffinityPlaylist(doc, spotify, uris(1), "N", "D"),
    ).resolves.toBe("pl1");
    expect(logger.warn).toHaveBeenCalled();
    expect((await reload(doc))?.coverVersion).toBeNull();
  });
});
