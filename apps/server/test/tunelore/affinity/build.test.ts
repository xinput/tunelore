import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import {
  AlbumModel,
  ArtistModel,
  TrackModel,
} from "../../../src/database/Models";
import { CollaborativeMode } from "../../../src/database/queries/collaborative";
import {
  BuildRunningError,
  buildAffinityPlaylist,
  NoTracksError,
} from "../../../src/tunelore/affinity/build";
import {
  findAffinityById,
  listAffinityPlaylists,
} from "../../../src/tunelore/affinity/store";
import { untrackArtist } from "../../../src/tunelore/untracked";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

const NOW = new Date(2026, 9, 9, 12, 0);
const MONTH = { type: "preset", name: "This month" } as const;

function fakeSpotify() {
  return {
    createPrivatePlaylist: vi.fn(async () => "pl-new"),
    replacePlaylist: vi.fn(async (_id: string, _uris: string[]) => {}),
    addTracksToPlaylist: vi.fn(async () => {}),
    setPlaylistDetails: vi.fn(async () => {}),
    setPlaylistCover: vi.fn(async () => {}),
    saveToLibrary: vi.fn(async (_uris: string[]) => {}),
  };
}

async function song(id: string, artistId: string) {
  await TrackModel.create({
    id,
    name: id,
    artists: [artistId],
    album: `al-${id}`,
  });
  await AlbumModel.create({ id: `al-${id}`, name: `Album ${id}` });
  if (!(await ArtistModel.exists({ id: artistId }))) {
    await ArtistModel.create({ id: artistId, name: `Artist ${artistId}` });
  }
}

/** Both users play the track `times` times on 5 October. */
async function shared(
  users: Types.ObjectId[],
  id: string,
  artistId: string,
  times: number,
) {
  await song(id, artistId);
  for (const user of users) {
    await playTrack(
      user,
      id,
      artistId,
      Array.from({ length: times }, (_, i) => new Date(2026, 9, 5, 10, i)),
    );
  }
}

describe("buildAffinityPlaylist", () => {
  it("writes shared tracks in ranking order and stores the build", async () => {
    const owner = await makeUser({ username: "Alex" });
    const other = await makeUser({ username: "Ben" });
    const ids = [owner._id, other._id];
    await shared(ids, "t1", "a1", 5);
    await shared(ids, "t2", "a2", 3);
    await shared(ids, "t3", "a3", 1);
    const spotify = fakeSpotify();
    const doc = await buildAffinityPlaylist(
      owner,
      {
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: CollaborativeMode.AVERAGE,
        nb: 50,
      },
      spotify,
      NOW,
    );
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("pl-new", [
      "spotify:track:t1",
      "spotify:track:t2",
      "spotify:track:t3",
    ]);
    expect(spotify.createPrivatePlaylist).toHaveBeenCalledWith(
      "Tunelore Alex x Ben",
    );
    expect(doc.name).toBe("Tunelore Alex x Ben");
    expect(doc.lastTrackCount).toBe(3);
    expect(doc.lastBuiltAt).toEqual(NOW);
    expect(doc.playlistId).toBe("pl-new");
  });

  it("leaves out ignored artists and still fills nb", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const ids = [owner._id, other._id];
    await shared(ids, "t1", "ignored", 9);
    for (let i = 2; i <= 12; i += 1) {
      await shared(ids, `t${i}`, `a${i}`, 1);
    }
    await untrackArtist(owner._id, "ignored", "Artist ignored");
    const spotify = fakeSpotify();
    const doc = await buildAffinityPlaylist(
      owner,
      {
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: CollaborativeMode.AVERAGE,
        nb: 10,
      },
      spotify,
      NOW,
    );
    const written = spotify.replacePlaylist.mock.calls[0]![1];
    expect(written).toHaveLength(10);
    expect(written).not.toContain("spotify:track:t1");
    expect(doc.lastTrackCount).toBe(10);
  });

  it("leaves out audiobooks and audio dramas released as music", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const ids = [owner._id, other._id];
    await shared(ids, "t1", "a1", 9);
    await TrackModel.updateOne(
      { id: "t1" },
      { name: "Kapitel 12 - Die Höhle" },
    );
    await shared(ids, "t2", "a2", 8);
    await AlbumModel.updateOne(
      { id: "al-t2" },
      { name: "Der Schwarm (ungekürzt)" },
    );
    await shared(ids, "t3", "a3", 7);
    await ArtistModel.updateOne({ id: "a3" }, { genres: ["hörspiel"] });
    await shared(ids, "t4", "a4", 1);
    const spotify = fakeSpotify();
    await buildAffinityPlaylist(
      owner,
      {
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: CollaborativeMode.AVERAGE,
        nb: 10,
      },
      spotify,
      NOW,
    );
    expect(spotify.replacePlaylist).toHaveBeenCalledWith("pl-new", [
      "spotify:track:t4",
    ]);
  });

  it("throws NoTracksError without touching Spotify or the stored playlist", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const input = {
      userIds: [other._id.toString()],
      interval: MONTH,
      mode: CollaborativeMode.MINIMA,
      nb: 50,
    };
    await shared([owner._id, other._id], "t1", "ignored", 3);
    const first = await buildAffinityPlaylist(owner, input, fakeSpotify(), NOW);
    await untrackArtist(owner._id, "ignored", "Artist ignored");
    const spotify = fakeSpotify();
    await expect(
      buildAffinityPlaylist(owner, input, spotify, NOW),
    ).rejects.toBeInstanceOf(NoTracksError);
    expect(spotify.replacePlaylist).not.toHaveBeenCalled();
    expect(
      (await findAffinityById(owner._id, first._id.toString()))?.playlistId,
    ).toBe("pl-new");
  });

  it("throws NoTracksError when nobody played anything in the period", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    await expect(
      buildAffinityPlaylist(
        owner,
        {
          userIds: [other._id.toString()],
          interval: MONTH,
          mode: CollaborativeMode.MINIMA,
          nb: 50,
        },
        fakeSpotify(),
        NOW,
      ),
    ).rejects.toBeInstanceOf(NoTracksError);
  });

  async function disjointPlays() {
    const owner = await makeUser();
    const other = await makeUser();
    await song("t1", "a1");
    await song("t2", "a2");
    await playTrack(owner._id, "t1", "a1", [new Date(2026, 9, 5, 10)]);
    await playTrack(other._id, "t2", "a2", [new Date(2026, 9, 5, 11)]);
    return { owner, other };
  }

  it("throws NoTracksError in minima mode when the users share no songs", async () => {
    const { owner, other } = await disjointPlays();
    const spotify = fakeSpotify();
    await expect(
      buildAffinityPlaylist(
        owner,
        {
          userIds: [other._id.toString()],
          interval: MONTH,
          mode: CollaborativeMode.MINIMA,
          nb: 50,
        },
        spotify,
        NOW,
      ),
    ).rejects.toBeInstanceOf(NoTracksError);
    expect(spotify.replacePlaylist).not.toHaveBeenCalled();
  });

  it("keeps songs only one user played in average mode, like the Affinity page", async () => {
    const { owner, other } = await disjointPlays();
    const spotify = fakeSpotify();
    const doc = await buildAffinityPlaylist(
      owner,
      {
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: CollaborativeMode.AVERAGE,
        nb: 50,
      },
      spotify,
      NOW,
    );
    expect([...spotify.replacePlaylist.mock.calls[0]![1]].sort()).toEqual([
      "spotify:track:t1",
      "spotify:track:t2",
    ]);
    expect(doc.lastTrackCount).toBe(2);
  });

  it("throws NoTracksError when one user has no plays in the period", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    await song("t1", "a1");
    await playTrack(owner._id, "t1", "a1", [new Date(2026, 9, 5, 10)]);
    await expect(
      buildAffinityPlaylist(
        owner,
        {
          userIds: [other._id.toString()],
          interval: MONTH,
          mode: CollaborativeMode.AVERAGE,
          nb: 50,
        },
        fakeSpotify(),
        NOW,
      ),
    ).rejects.toBeInstanceOf(NoTracksError);
  });

  it("stores the name even when the first Spotify write fails", async () => {
    const owner = await makeUser({ username: "Alex" });
    const other = await makeUser({ username: "Ben" });
    await shared([owner._id, other._id], "t1", "a1", 2);
    const spotify = fakeSpotify();
    spotify.createPrivatePlaylist.mockRejectedValueOnce(new Error("403"));
    await expect(
      buildAffinityPlaylist(
        owner,
        {
          userIds: [other._id.toString()],
          interval: MONTH,
          mode: CollaborativeMode.AVERAGE,
          nb: 50,
        },
        spotify,
        NOW,
      ),
    ).rejects.toThrow("403");
    const [doc] = await listAffinityPlaylists(owner._id);
    expect(doc?.name).toBe("Tunelore Alex x Ben");
  });

  it("refuses a second build of the same playlist while one runs", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    await shared([owner._id, other._id], "t1", "a1", 2);
    const input = {
      userIds: [other._id.toString()],
      interval: MONTH,
      mode: CollaborativeMode.AVERAGE,
      nb: 50,
    };
    let release!: () => void;
    const slow = fakeSpotify();
    slow.replacePlaylist.mockImplementation(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const running = buildAffinityPlaylist(owner, input, slow, NOW);
    await vi.waitFor(() => expect(slow.replacePlaylist).toHaveBeenCalled());
    await expect(
      buildAffinityPlaylist(owner, input, fakeSpotify(), NOW),
    ).rejects.toBeInstanceOf(BuildRunningError);
    release();
    await running;
    await expect(
      buildAffinityPlaylist(owner, input, fakeSpotify(), NOW),
    ).resolves.toBeDefined();
  });

  it("maps the same users in a different order to the same playlist", async () => {
    const owner = await makeUser();
    const b = await makeUser();
    const c = await makeUser();
    await shared([owner._id, b._id, c._id], "t1", "a1", 2);
    const base = { interval: MONTH, mode: CollaborativeMode.AVERAGE, nb: 50 };
    const first = await buildAffinityPlaylist(
      owner,
      { ...base, userIds: [b._id.toString(), c._id.toString()] },
      fakeSpotify(),
      NOW,
    );
    const second = await buildAffinityPlaylist(
      owner,
      {
        ...base,
        userIds: [c._id.toString(), owner._id.toString(), b._id.toString()],
      },
      fakeSpotify(),
      NOW,
    );
    expect(second._id).toEqual(first._id);
    expect(await listAffinityPlaylists(owner._id)).toHaveLength(1);
  });
});
