import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import type { User } from "../../../src/database/schemas/user";
import { UntrackedArtistModel } from "../../../src/tunelore/models";
import {
  buildWrappedPlaylist,
  findWrappedPlaylist,
  WrappedBuildRunningError,
  wrappedDescription,
  wrappedPlaylistName,
} from "../../../src/tunelore/wrapped/playlist";
import { NoPlaysError } from "../../../src/tunelore/wrapped/types";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const NOW = new Date(2026, 9, 10, 12, 0); // Saturday

function fakeSpotify() {
  return {
    createPrivatePlaylist: vi.fn(async () => "pl-new"),
    replacePlaylist: vi.fn(async (_id: string, _uris: string[]) => {}),
    addTracksToPlaylist: vi.fn(async (_id: string, _uris: string[]) => {}),
    setPlaylistDetails: vi.fn(async () => {}),
    setPlaylistCover: vi.fn(async () => {}),
    saveToLibrary: vi.fn(async (_uris: string[]) => {}),
  };
}

function user(): Promise<User> {
  return makeUser({
    settings: { timezone: "UTC", dateFormat: "default" } as User["settings"],
  });
}

/** Song `t<i>` by artist `a<i>`, played `times` times in 2026. */
async function plays(u: User, i: number, times: number, artist = `a${i}`) {
  await playTrack(
    u._id as Types.ObjectId,
    `t${i}`,
    artist,
    Array.from(
      { length: times },
      (_, k) => new Date(Date.UTC(2026, 1, 1, 10, k)),
    ),
  );
}

describe("naming", () => {
  it("names the playlist by year", () => {
    expect(wrappedPlaylistName(2026)).toBe("Tunelore Top 2026");
  });

  it("description uses en-GB date", () => {
    expect(wrappedDescription(2026, NOW)).toBe(
      "Your top songs of 2026 · Updated Sat 10 Oct",
    );
  });
});

describe("buildWrappedPlaylist", () => {
  it("writes the top 50 songs of the year in order", async () => {
    const u = await user();
    for (let i = 0; i < 60; i += 1) {
      await plays(u, i, i === 7 ? 99 : 1);
    }
    const spotify = fakeSpotify();
    await buildWrappedPlaylist(u, 2026, spotify, NOW);
    const uris = spotify.replacePlaylist.mock.calls[0]![1];
    expect(uris).toHaveLength(50);
    expect(uris[0]).toBe("spotify:track:t7");
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledWith(
      "Tunelore Top 2026",
    );
  });

  it("drops ignored artists before the cut", async () => {
    const u = await user();
    await plays(u, 1, 9, "ignored");
    await plays(u, 2, 3);
    await UntrackedArtistModel.create({
      userId: u._id,
      artistId: "ignored",
      artistName: "Ignored",
    });
    const spotify = fakeSpotify();
    await buildWrappedPlaylist(u, 2026, spotify, NOW);
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("pl-new", [
      "spotify:track:t2",
    ]);
  });

  it("throws NoPlaysError without touching Spotify", async () => {
    const u = await user();
    const spotify = fakeSpotify();
    await expect(
      buildWrappedPlaylist(u, 2025, spotify, NOW),
    ).rejects.toBeInstanceOf(NoPlaysError);
    expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
    expect(await findWrappedPlaylist(u._id as Types.ObjectId, 2025)).toBeNull();
  });

  it("reuses the stored playlist id on the second build and stores lastTrackCount", async () => {
    const u = await user();
    await plays(u, 1, 2);
    await plays(u, 2, 1);
    const spotify = fakeSpotify();
    await buildWrappedPlaylist(u, 2026, spotify, NOW);
    const doc = await buildWrappedPlaylist(u, 2026, spotify, NOW);
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
    expect(doc.playlistId).toBe("pl-new");
    expect(doc.lastTrackCount).toBe(2);
    expect(doc.lastBuiltAt).toEqual(NOW);
  });

  it("rejects a second build while one runs", async () => {
    const u = await user();
    await plays(u, 1, 1);
    const spotify = fakeSpotify();
    let release!: () => void;
    spotify.replacePlaylist.mockImplementationOnce(
      () => new Promise<void>((r) => (release = r)),
    );
    const first = buildWrappedPlaylist(u, 2026, spotify, NOW);
    await vi.waitFor(() => expect(spotify.replacePlaylist).toHaveBeenCalled());
    await expect(
      buildWrappedPlaylist(u, 2026, spotify, NOW),
    ).rejects.toBeInstanceOf(WrappedBuildRunningError);
    release();
    await first;
  });
});
