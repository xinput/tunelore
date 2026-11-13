import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { ReleaseModel, WatchlistModel } from "../../../src/tunelore/models";
import {
  getSettings,
  setWeeklyState,
  updateSettings,
} from "../../../src/tunelore/settings";
import { untrackArtist } from "../../../src/tunelore/untracked";
import type { DeezerClient } from "../../../src/tunelore/weekly/deezer";
import type { LastfmClient } from "../../../src/tunelore/weekly/lastfm";
import {
  runWeeklyBuild,
  type WeeklyDeps,
} from "../../../src/tunelore/weekly/run";
import {
  knownTrack,
  makeUser,
  playTrack,
  releaseFixture,
  useMemoryMongo,
} from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

const NOW = new Date(2026, 9, 9, 6, 15); // Friday, after the default slot
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);

function fakeSpotify() {
  return {
    albumTracks: vi.fn(async (albumId: string) => [
      {
        id: `${albumId}-t`,
        name: "Song",
        duration_ms: 200_000,
        uri: `spotify:track:${albumId}-t`,
        artists: [{ id: "a", name: "A" }],
      },
    ]),
    searchTracks: vi.fn(async (title: string, artist: string) => [
      {
        id: `${artist}-${title}`,
        name: title,
        uri: `spotify:track:${artist}-${title}`,
        artists: [{ id: artist, name: artist }],
      },
    ]),
    setPlaylistCover: vi.fn(async () => {}),
    createPrivatePlaylist: vi.fn(async () => "new-id"),
    replacePlaylist: vi.fn(async (_id: string, _uris: string[]) => {}),
    setPlaylistDescription: vi.fn(async () => {}),
    saveToLibrary: vi.fn(async (_uris: string[]) => {}),
  };
}

type FakeSpotify = ReturnType<typeof fakeSpotify>;

function deps(
  spotifyByUser: Record<string, FakeSpotify> = {},
  overrides: Partial<Omit<WeeklyDeps, "spotifyFor">> = {},
) {
  const fallback = fakeSpotify();
  const spotifyFor = vi.fn((id: string) => spotifyByUser[id] ?? fallback);
  const result: WeeklyDeps = {
    lastfm: null,
    deezer: null,
    random: () => 0.5,
    syncReleases: vi.fn(async () => {}),
    now: () => NOW,
    pause: async () => {},
    blocked: () => false,
    ...overrides,
    spotifyFor,
  };
  return { ...result, spotifyFor };
}

async function enabledUser() {
  const user = await makeUser();
  await updateSettings(user._id, { weekly: { enabled: true } });
  return user;
}

async function weeklyTop(userId: Types.ObjectId) {
  await knownTrack("top1", "Top One", "a1", "A1");
  await playTrack(userId, "top1", "a1", [daysAgo(1)]);
}

/** Deezer fake: every seed has `artist` as its only related artist. */
function deezerSuggesting(artist: string): DeezerClient {
  return {
    searchArtist: vi.fn(async (name: string) => ({ id: 1, name })),
    related: vi.fn(async () => [{ id: 2, name: artist }]),
    topTracks: vi.fn(async () => [
      { title: `${artist.toLowerCase()}1`, artist },
    ]),
  };
}

const urisOf = (s: FakeSpotify) => s.replacePlaylist.mock.calls[0]?.[1] ?? [];

describe("runWeeklyBuild", () => {
  it("onlyDue builds only enabled users whose slot passed", async () => {
    const due = await enabledUser();
    const disabled = await makeUser();
    const built = await enabledUser();
    await setWeeklyState(built._id, {
      lastBuiltAt: new Date(2026, 9, 9, 6, 0),
    });
    const d = deps();
    await runWeeklyBuild(d, { onlyDue: true });
    expect(d.spotifyFor.mock.calls.map((c) => c[0])).toEqual([
      due._id.toString(),
    ]);
    expect(disabled).toBeDefined();
  });

  it("userIds builds even when not due and even when disabled", async () => {
    const disabled = await makeUser();
    await enabledUser();
    const d = deps();
    await runWeeklyBuild(d, { userIds: [disabled._id] });
    expect(d.spotifyFor.mock.calls.map((c) => c[0])).toEqual([
      disabled._id.toString(),
    ]);
  });

  it("first build creates the playlist and sets lastBuiltAt", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const spotify = fakeSpotify();
    await runWeeklyBuild(deps({ [user._id.toString()]: spotify }), {
      onlyDue: true,
    });
    expect(urisOf(spotify)).toEqual(["spotify:track:top1"]);
    const { weekly } = await getSettings(user._id);
    expect(weekly.playlistId).toBe("new-id");
    expect(weekly.lastBuiltAt).toEqual(NOW);
  });

  it("uses fallback when lastfm is null", async () => {
    const user = await enabledUser();
    await knownTrack("fav", "Fav", "a1", "A1");
    await playTrack(user._id, "fav", "a1", [
      daysAgo(60),
      daysAgo(61),
      daysAgo(62),
    ]);
    const spotify = fakeSpotify();
    await runWeeklyBuild(deps({ [user._id.toString()]: spotify }), {
      onlyDue: true,
    });
    expect(urisOf(spotify)).toEqual(["spotify:track:fav"]);
    expect(spotify.searchTracks).not.toHaveBeenCalled();
  });

  it("adds Last.fm recommendations after releases and top", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const lastfm: LastfmClient = {
      similarArtists: vi.fn(async () => [{ name: "C", match: 1 }]),
      topTracks: vi.fn(async () => [{ title: "c1", artist: "C" }]),
    };
    const spotify = fakeSpotify();
    await runWeeklyBuild(deps({ [user._id.toString()]: spotify }, { lastfm }), {
      onlyDue: true,
    });
    expect(lastfm.similarArtists).toHaveBeenCalledWith("A1");
    expect(urisOf(spotify)).toEqual([
      "spotify:track:top1",
      "spotify:track:C-c1",
    ]);
  });

  it("stores the recommended artists after a successful build", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const spotify = fakeSpotify();
    await runWeeklyBuild(
      deps(
        { [user._id.toString()]: spotify },
        { deezer: deezerSuggesting("C") },
      ),
      { onlyDue: true },
    );
    expect(urisOf(spotify)).toContain("spotify:track:C-c1");
    expect((await getSettings(user._id)).weekly.lastRecommended).toEqual([
      { artistId: "C", artistName: "C" },
    ]);
  });

  it("keeps lastRecommended when the build fails", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    await setWeeklyState(user._id, {
      lastRecommended: [{ artistId: "old", artistName: "Old" }],
    });
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValue(new Error("403"));
    await runWeeklyBuild(
      deps(
        { [user._id.toString()]: spotify },
        { deezer: deezerSuggesting("C") },
      ),
      { onlyDue: true },
    );
    expect((await getSettings(user._id)).weekly.lastRecommended).toEqual([
      { artistId: "old", artistName: "Old" },
    ]);
  });

  it("skips ignored artists", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    await untrackArtist(user._id, "C", "C");
    const spotify = fakeSpotify();
    await runWeeklyBuild(
      deps(
        { [user._id.toString()]: spotify },
        { deezer: deezerSuggesting("C") },
      ),
      { onlyDue: true },
    );
    expect(urisOf(spotify)).not.toContain("spotify:track:C-c1");
    expect((await getSettings(user._id)).weekly.lastRecommended).toEqual([]);
  });

  it("still builds when both recommendation sources fail", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const down = new Error("down");
    const deezer: DeezerClient = {
      searchArtist: vi.fn(async () => Promise.reject(down)),
      related: vi.fn(async () => Promise.reject(down)),
      topTracks: vi.fn(async () => Promise.reject(down)),
    };
    const spotify = fakeSpotify();
    await runWeeklyBuild(deps({ [user._id.toString()]: spotify }, { deezer }), {
      onlyDue: true,
    });
    expect(deezer.searchArtist).toHaveBeenCalled();
    expect(urisOf(spotify)).toEqual(["spotify:track:top1"]);
    expect((await getSettings(user._id)).weekly.lastBuiltAt).toEqual(NOW);
  });

  it("builds from releases and fallback for a user without plays this week", async () => {
    const user = await enabledUser();
    await WatchlistModel.create({
      userId: user._id,
      followedIds: ["a"],
      playedIds: [],
      names: {},
      updatedAt: NOW,
    });
    await ReleaseModel.create(
      releaseFixture("r1", { artistId: "a", releaseDate: "2026-10-09" }),
    );
    const spotify = fakeSpotify();
    await runWeeklyBuild(deps({ [user._id.toString()]: spotify }), {
      onlyDue: true,
    });
    // r1-t is the new release; fallback cannot reuse it.
    expect(urisOf(spotify)).toEqual(["spotify:track:r1-t"]);
    expect((await getSettings(user._id)).weekly.lastBuiltAt).toEqual(NOW);
  });

  it("leaves lastBuiltAt unchanged when the Spotify write fails", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValueOnce(new Error("403"));
    await runWeeklyBuild(deps({ [user._id.toString()]: spotify }), {
      onlyDue: true,
    });
    expect((await getSettings(user._id)).weekly.lastBuiltAt).toBeNull();
  });

  it("records the attempt so a failed build is not retried on the next tick", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const spotify = fakeSpotify();
    spotify.replacePlaylist.mockRejectedValue(new Error("403"));
    const d = deps({ [user._id.toString()]: spotify });
    await runWeeklyBuild(d, { onlyDue: true });
    expect((await getSettings(user._id)).weekly.lastAttemptAt).toEqual(NOW);
    const nextTick = new Date(NOW.getTime() + 3_600_000);
    await runWeeklyBuild({ ...d, now: () => nextTick }, { onlyDue: true });
    expect(d.spotifyFor).toHaveBeenCalledTimes(1);
  });

  it("one user's failure does not stop the next user", async () => {
    const first = await enabledUser();
    const second = await enabledUser();
    await weeklyTop(first._id);
    await playTrack(second._id, "top1", "a1", [daysAgo(1)]);
    const failing = fakeSpotify();
    failing.replacePlaylist.mockRejectedValue(new Error("403"));
    await runWeeklyBuild(
      deps({
        [first._id.toString()]: failing,
        [second._id.toString()]: fakeSpotify(),
      }),
      { onlyDue: true },
    );
    expect((await getSettings(first._id)).weekly.lastBuiltAt).toBeNull();
    expect((await getSettings(second._id)).weekly.lastBuiltAt).toEqual(NOW);
  });

  it("a release sync failure still builds from stored releases", async () => {
    const user = await enabledUser();
    await weeklyTop(user._id);
    const spotify = fakeSpotify();
    await runWeeklyBuild(
      deps(
        { [user._id.toString()]: spotify },
        { syncReleases: vi.fn().mockRejectedValue(new Error("spotify down")) },
      ),
      { onlyDue: true },
    );
    expect(urisOf(spotify)).toEqual(["spotify:track:top1"]);
  });
});
