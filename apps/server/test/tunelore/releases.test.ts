import { describe, expect, it, vi } from "vitest";

// RELEASE_PACE_MS between artists would slow every sync test down.
vi.mock("../../src/tools/misc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/tools/misc")>()),
  wait: async () => {},
}));

import { HttpError } from "../../src/tools/apis/queueHttpClient";
import {
  SpotifyAPI,
  type SpotifyAlbumItem,
} from "../../src/tools/apis/spotifyApi";
import { logger } from "../../src/tools/logger";
import {
  AlertModel,
  ReleaseModel,
  getGlobal,
  type Release,
} from "../../src/tunelore/models";
import {
  TRACK_BACKFILL_PER_SYNC,
  lookbackDate,
  releaseDateEnd,
  runReleaseSync,
  toRelease,
  withCredits,
  type ReleaseSpotify,
} from "../../src/tunelore/releases";
import {
  getSettings,
  setBaseline,
  setReleasesSyncedAt,
  updateSettings,
} from "../../src/tunelore/settings";
import { addPlays, makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

const NOW = new Date("2026-10-01T08:00:00Z");
const album = (
  id: string,
  o: Partial<SpotifyAlbumItem> = {},
): SpotifyAlbumItem => ({
  id,
  name: `T-${id}`,
  album_type: "album",
  total_tracks: 10,
  release_date: "2026-09-30",
  uri: `spotify:album:${id}`,
  external_urls: { spotify: `https://open.spotify.com/album/${id}` },
  images: [{ url: `https://img/${id}` }],
  artists: [{ id: "a", name: "A" }],
  ...o,
});

describe("toRelease", () => {
  it("classifies a single with more than 2 tracks as ep", () => {
    const artist = { id: "a", name: "A" };
    expect(
      toRelease(album("x", { album_type: "single", total_tracks: 3 }), artist)
        .type,
    ).toBe("ep");
    expect(
      toRelease(album("y", { album_type: "single", total_tracks: 2 }), artist)
        .type,
    ).toBe("single");
  });

  it("maps fields and falls back to a null cover", () => {
    const r = toRelease(
      album("x", { images: [] }),
      { id: "a", name: "A" },
      NOW,
    );
    expect(r).toMatchObject({
      id: "x",
      artistId: "a",
      artistName: "A",
      title: "T-x",
      type: "album",
      releaseDate: "2026-09-30",
      spotifyUri: "spotify:album:x",
      spotifyUrl: "https://open.spotify.com/album/x",
      coverUrl: null,
      firstSeenAt: NOW,
    });
  });

  it("credits every album artist, also when another one was fetched", () => {
    const r = toRelease(
      album("x", {
        artists: [
          { id: "wcar", name: "We Came As Romans" },
          { id: "mts", name: "Make Them Suffer" },
        ],
      }),
      { id: "mts", name: "Make Them Suffer" },
    );
    expect(r).toMatchObject({
      artistId: "wcar",
      artistIds: ["wcar", "mts"],
      artistName: "We Came As Romans, Make Them Suffer",
    });
  });
});

describe("withCredits", () => {
  it("adds new artists after the credited ones, each once", () => {
    const r = toRelease(album("x"), { id: "a", name: "A" });
    expect(
      withCredits(r, [
        { id: "a", name: "A" },
        { id: "g", name: "Guest" },
        { id: "g", name: "Guest" },
      ]),
    ).toMatchObject({
      artistId: "a",
      artistIds: ["a", "g"],
      artistName: "A, Guest",
    });
  });

  it("starts from artistId on releases stored without artistIds", () => {
    expect(
      withCredits({ artistId: "a", artistName: "A" }, [{ id: "g", name: "G" }]),
    ).toEqual({ artistId: "a", artistIds: ["a", "g"], artistName: "A, G" });
  });
});

describe("SpotifyAPI.artistAlbums", () => {
  it("fetches albums and singles separately and concatenates them", async () => {
    const get = vi.fn(async (url: string) => ({
      data: {
        items: url.includes("include_groups=single")
          ? [album("s1", { album_type: "single" })]
          : [album("a1")],
      },
    }));
    vi.spyOn(
      SpotifyAPI.prototype as unknown as { checkToken: () => unknown },
      "checkToken",
    ).mockResolvedValue({ get });
    const items = await new SpotifyAPI("u").artistAlbums("art");
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      "/artists/art/albums?include_groups=album&limit=20&market=from_token",
      "/artists/art/albums?include_groups=single&limit=20&market=from_token",
    ]);
    expect(items.map((i) => i.id)).toEqual(["a1", "s1"]);
  });
});

describe("releaseDateEnd", () => {
  it("pads year and year-month dates to the end of the period", () => {
    expect(releaseDateEnd("2026")).toBe("2026-12-31");
    expect(releaseDateEnd("2026-12")).toBe("2026-12-31");
    expect(releaseDateEnd("2028-02")).toBe("2028-02-29");
    expect(releaseDateEnd("2026-11-05")).toBe("2026-11-05");
  });
});

describe("lookbackDate", () => {
  it("is 3 months back when never checked", () => {
    expect(lookbackDate(null, NOW)).toBe("2026-07-01");
  });

  it("is 7 days before the last check otherwise", () => {
    expect(lookbackDate(new Date("2026-09-30T08:00:00Z"), NOW)).toBe(
      "2026-09-23",
    );
  });
});

describe("runReleaseSync", () => {
  it("first sync is silent, second sync notifies only the new release", async () => {
    await makeUser();
    let albums = [album("old")];
    const spotify = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums: vi.fn(async () => albums),
    };
    const notifier = vi.fn();
    const deps = {
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier,
      now: () => NOW,
    };
    await runReleaseSync(deps);
    expect(notifier).not.toHaveBeenCalled();
    albums = [album("old"), album("new")];
    await runReleaseSync(deps);
    expect(notifier).toHaveBeenCalledTimes(1);
    expect(notifier.mock.calls[0]![2].map((r: Release) => r.id)).toEqual([
      "new",
    ]);
  });

  it("fetches each artist once for two users and keeps users independent", async () => {
    const [u1, u2] = [await makeUser(), await makeUser()];
    const artistAlbums = vi.fn(async () => [album("r1")]);
    const spotify = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums,
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect(artistAlbums).toHaveBeenCalledTimes(1);
    expect(await AlertModel.countDocuments({ userId: u1._id })).toBe(1);
    expect(await AlertModel.countDocuments({ userId: u2._id })).toBe(1);
  });

  it("continues with the next artist when one artist fails", async () => {
    await makeUser();
    const spotify = {
      followedArtists: async () => [
        { id: "bad", name: "Bad" },
        { id: "ok", name: "Ok" },
      ],
      artistAlbums: vi.fn(async (id: string) => {
        if (id === "bad") {
          throw new Error("boom");
        }
        return [album("r-ok")];
      }),
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect(await ReleaseModel.countDocuments({ id: "r-ok" })).toBe(1);
  });

  it("drops albums older than the lookback date", async () => {
    await makeUser();
    const spotify = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums: async () => [
        album("ancient", { release_date: "2020-01-01" }),
      ],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect(await ReleaseModel.countDocuments()).toBe(0);
  });

  it("skips a user whose watchlist fails and still syncs the others", async () => {
    await makeUser();
    await makeUser();
    let calls = 0;
    const spotify = {
      followedArtists: async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error("network");
        }
        return [{ id: "a", name: "A" }];
      },
      artistAlbums: async () => [album("r1")],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect(await ReleaseModel.countDocuments({ id: "r1" })).toBe(1);
  });

  it("stores releasesCheckedAt after a sync", async () => {
    await makeUser();
    const spotify = {
      followedArtists: async () => [],
      artistAlbums: async () => [],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect((await getGlobal()).releasesCheckedAt).toEqual(NOW);
  });

  it("names a release after the album's artist when the watchlist has no name", async () => {
    const u = await makeUser();
    await addPlays(u._id, "p", 20, new Date("2026-09-20T00:00:00Z"));
    const spotify = {
      followedArtists: async () => [],
      artistAlbums: async () => [
        album("r-p", { artists: [{ id: "p", name: "Played Artist" }] }),
      ],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect((await ReleaseModel.findOne({ id: "r-p" }))?.artistName).toBe(
      "Played Artist",
    );
  });

  it("keeps all artists of a joint release fetched for both of them", async () => {
    await makeUser();
    const joint = album("joint", {
      artists: [
        { id: "wcar", name: "We Came As Romans" },
        { id: "mts", name: "Make Them Suffer" },
      ],
    });
    const spotify = {
      followedArtists: async () => [
        { id: "wcar", name: "We Came As Romans" },
        { id: "mts", name: "Make Them Suffer" },
      ],
      artistAlbums: async () => [joint],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect(await ReleaseModel.findOne({ id: "joint" }).lean()).toMatchObject({
      artistIds: ["wcar", "mts"],
      artistName: "We Came As Romans, Make Them Suffer",
    });
  });

  it("falls back to the artist id when no name is known anywhere", async () => {
    const u = await makeUser();
    await addPlays(u._id, "p", 20, new Date("2026-09-20T00:00:00Z"));
    const spotify = {
      followedArtists: async () => [],
      artistAlbums: async () => [album("r-p", { artists: [] })],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect((await ReleaseModel.findOne({ id: "r-p" }))?.artistName).toBe("p");
  });

  it("an artist both followed and played gives one alert and one notification", async () => {
    const u = await makeUser();
    await addPlays(u._id, "a", 25, new Date("2026-09-20T00:00:00Z"));
    await setBaseline(u._id, "release", new Date("2026-09-01T00:00:00Z"));
    const artistAlbums = vi.fn(async () => [album("r1")]);
    const spotify = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums,
    };
    const notifier = vi.fn();
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier,
      now: () => NOW,
    });
    expect(artistAlbums).toHaveBeenCalledTimes(1);
    expect(await AlertModel.countDocuments({ userId: u._id })).toBe(1);
    expect(notifier).toHaveBeenCalledTimes(1);
    expect(notifier.mock.calls[0]![2].map((r: Release) => r.id)).toEqual([
      "r1",
    ]);
  });

  it("keeps year and year-month dates of the lookback period", async () => {
    await makeUser();
    const spotify = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums: async () => [
        album("year", { release_date: "2026" }),
        album("month", { release_date: "2026-07" }),
        album("old-month", { release_date: "2026-06" }),
      ],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    // Lookback without a previous sync: 2026-07-01.
    expect((await ReleaseModel.distinct("id")).sort()).toEqual([
      "month",
      "year",
    ]);
  });

  describe("lookback after an incomplete run", () => {
    const LAST = new Date("2026-09-20T08:00:00Z");
    const artists = [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ];

    it("keeps lastSyncAt when a block stops the artist loop", async () => {
      const u = await makeUser();
      await setReleasesSyncedAt(u._id, LAST);
      let blocked = false;
      await runReleaseSync({
        spotifyFor: () =>
          ({
            followedArtists: async () => artists,
            artistAlbums: async () => {
              blocked = true;
              return [album("x")];
            },
          }) as unknown as ReleaseSpotify,
        notifier: vi.fn(),
        now: () => NOW,
        blocked: () => blocked,
      });
      expect((await getSettings(u._id)).releases.lastSyncAt).toEqual(LAST);
      expect((await getGlobal()).releasesCheckedAt).toBeNull();
    });

    it("keeps lastSyncAt when an artist fails, but not for an artist gone from Spotify", async () => {
      const u = await makeUser();
      await setReleasesSyncedAt(u._id, LAST);
      const run = (error: Error) =>
        runReleaseSync({
          spotifyFor: () =>
            ({
              followedArtists: async () => artists,
              artistAlbums: async (id: string) => {
                if (id === "b") throw error;
                return [album("x")];
              },
            }) as unknown as ReleaseSpotify,
          notifier: vi.fn(),
          now: () => NOW,
        });
      await run(new Error("socket hang up"));
      expect((await getSettings(u._id)).releases.lastSyncAt).toEqual(LAST);
      await run(
        new HttpError({ status: 404, statusText: "Not Found", body: "" }),
      );
      expect((await getSettings(u._id)).releases.lastSyncAt).toEqual(NOW);
      expect((await getGlobal()).releasesCheckedAt).toEqual(NOW);
    });
  });

  describe("every artist fetch fails", () => {
    const failing = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums: vi.fn(async () => {
        throw new Error("spotify down");
      }),
    };

    it("keeps the release baseline open and the lookback unchanged", async () => {
      const u = await makeUser();
      const notifier = vi.fn();
      await runReleaseSync({
        spotifyFor: () => failing as unknown as ReleaseSpotify,
        notifier,
        now: () => NOW,
      });
      expect((await getSettings(u._id)).baselineAt.releases).toBeNull();
      expect((await getGlobal()).releasesCheckedAt).toBeNull();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining("every artist"),
      );

      const ok = {
        followedArtists: async () => [{ id: "a", name: "A" }],
        artistAlbums: async () => [album("r1")],
      };
      await runReleaseSync({
        spotifyFor: () => ok as unknown as ReleaseSpotify,
        notifier,
        now: () => NOW,
      });
      expect(notifier).not.toHaveBeenCalled();
      expect(await AlertModel.find().distinct("status")).toEqual(["baseline"]);
      expect((await getGlobal()).releasesCheckedAt).toEqual(NOW);
    });

    it("still runs delivery for users that already have a baseline", async () => {
      const u = await makeUser();
      await setBaseline(u._id, "release", new Date("2026-09-01T00:00:00Z"));
      await ReleaseModel.create({
        ...toRelease(album("known"), { id: "a", name: "A" }, NOW),
      });
      const notifier = vi.fn();
      await runReleaseSync({
        spotifyFor: () => failing as unknown as ReleaseSpotify,
        notifier,
        now: () => NOW,
      });
      expect(notifier).toHaveBeenCalledTimes(1);
      expect((await getGlobal()).releasesCheckedAt).toBeNull();
    });
  });
});

describe("release interval", () => {
  const perUser = (map: Record<string, string>) => (userId: string) =>
    ({
      followedArtists: async () => [{ id: map[userId]!, name: map[userId]! }],
      artistAlbums: vi.fn(async (id: string) => [
        album(`r-${id}`, { artists: [{ id, name: id }] }),
      ]),
    }) as unknown as ReleaseSpotify;

  it("with onlyDue, syncs just the users whose interval has passed", async () => {
    const [due, fresh] = [await makeUser(), await makeUser()];
    await updateSettings(fresh._id, { releases: { intervalHours: 24 } });
    await setReleasesSyncedAt(fresh._id, new Date(NOW.getTime() - 3_600_000));
    await updateSettings(due._id, { releases: { intervalHours: 6 } });
    await setReleasesSyncedAt(due._id, new Date(NOW.getTime() - 7 * 3_600_000));
    await runReleaseSync(
      {
        spotifyFor: perUser({
          [due._id.toString()]: "d",
          [fresh._id.toString()]: "f",
        }),
        notifier: vi.fn(),
        now: () => NOW,
      },
      { onlyDue: true },
    );
    expect(await ReleaseModel.distinct("id")).toEqual(["r-d"]);
    expect((await getSettings(due._id)).releases.lastSyncAt).toEqual(NOW);
    expect((await getSettings(fresh._id)).releases.lastSyncAt).toEqual(
      new Date(NOW.getTime() - 3_600_000),
    );
  });

  it("records stored releases from before the lookback without an alert", async () => {
    const u = await makeUser();
    await setReleasesSyncedAt(u._id, new Date("2026-09-30T08:00:00Z"));
    await setBaseline(u._id, "release", new Date("2026-08-01"));
    // Stored earlier for somebody else who follows the artist
    await ReleaseModel.create(
      toRelease(album("old", { release_date: "2026-08-15" }), {
        id: "a",
        name: "A",
      }),
    );
    const notifier = vi.fn(async () => {});
    await runReleaseSync({
      spotifyFor: () =>
        ({
          followedArtists: async () => [{ id: "a", name: "A" }],
          artistAlbums: async () => [album("new")],
        }) as unknown as ReleaseSpotify,
      notifier,
      now: () => NOW,
    });
    expect(notifier).toHaveBeenCalledTimes(1);
    expect(notifier).toHaveBeenCalledWith(u._id, "release", [
      expect.objectContaining({ id: "new" }),
    ]);
    expect((await AlertModel.findOne({ itemId: "old" }))?.status).toBe(
      "baseline",
    );
  });

  it("waits before it retries an artist that fails, and keeps the lookback", async () => {
    const u = await makeUser();
    const before = new Date("2026-09-28T08:00:00Z");
    await setReleasesSyncedAt(u._id, before);
    await setBaseline(u._id, "release", before);
    const artistAlbums = vi.fn(async () => {
      throw new Error("500");
    });
    const sync = (hours: number) =>
      runReleaseSync(
        {
          spotifyFor: () =>
            ({
              followedArtists: async () => [{ id: "a", name: "A" }],
              artistAlbums,
            }) as unknown as ReleaseSpotify,
          notifier: vi.fn(),
          now: () => new Date(NOW.getTime() + hours * 3_600_000),
        },
        { onlyDue: true },
      );
    await sync(0);
    await sync(1);
    expect(artistAlbums).toHaveBeenCalledTimes(1);
    await sync(6);
    expect(artistAlbums).toHaveBeenCalledTimes(2);
    expect((await getSettings(u._id)).releases.lastSyncAt).toEqual(before);
  });

  it("with userIds, syncs those users even when they are not due", async () => {
    const [me, other] = [await makeUser(), await makeUser()];
    await setReleasesSyncedAt(me._id, NOW);
    await runReleaseSync(
      {
        spotifyFor: perUser({
          [me._id.toString()]: "m",
          [other._id.toString()]: "o",
        }),
        notifier: vi.fn(),
        now: () => NOW,
      },
      { userIds: [me._id] },
    );
    expect(await ReleaseModel.distinct("id")).toEqual(["r-m"]);
  });

  it("looks back from each user's own last sync", async () => {
    const u = await makeUser();
    await setReleasesSyncedAt(u._id, new Date("2026-09-30T08:00:00Z"));
    const spotify = {
      followedArtists: async () => [{ id: "a", name: "A" }],
      artistAlbums: async () => [
        album("recent", { release_date: "2026-09-25" }),
        album("older", { release_date: "2026-09-01" }),
      ],
    };
    await runReleaseSync({
      spotifyFor: () => spotify as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
    });
    expect(await ReleaseModel.distinct("id")).toEqual(["recent"]);
  });
});

describe("runReleaseSync pacing", () => {
  it("stops asking Spotify once a long 429 blocks it", async () => {
    await makeUser();
    const artistAlbums = vi.fn(async (_id: string) => [album("x")]);
    let blocked = false;
    await runReleaseSync({
      spotifyFor: () =>
        ({
          followedArtists: async () => [
            { id: "a", name: "A" },
            { id: "b", name: "B" },
            { id: "c", name: "C" },
          ],
          artistAlbums: vi.fn(async (id: string) => {
            blocked = true;
            return artistAlbums(id);
          }),
        }) as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
      blocked: () => blocked,
    });
    expect(artistAlbums).toHaveBeenCalledTimes(1);
  });

  it("pauses between artists", async () => {
    await makeUser();
    const pause = vi.fn(async () => {});
    await runReleaseSync({
      spotifyFor: () =>
        ({
          followedArtists: async () => [
            { id: "a", name: "A" },
            { id: "b", name: "B" },
          ],
          artistAlbums: async () => [],
        }) as unknown as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
      pause,
    });
    expect(pause).toHaveBeenCalledTimes(1);
  });
});

describe("track credits", () => {
  const wcar = { id: "wcar", name: "We Came As Romans" };
  const day = { id: "day", name: "Dayseeker" };
  // Spotify lists the single under the main artist; the guest is on the track.
  const oneByOne = album("obo", {
    album_type: "single",
    total_tracks: 1,
    artists: [wcar],
  });
  const track = (artists: { id: string; name: string }[]) => ({
    id: "t",
    name: "one by one",
    duration_ms: 1,
    uri: "spotify:track:t",
    artists,
  });
  const sync = (spotify: Partial<ReleaseSpotify>, blocked = () => false) =>
    runReleaseSync({
      spotifyFor: () =>
        ({ followedArtists: async () => [wcar], ...spotify }) as ReleaseSpotify,
      notifier: vi.fn(),
      now: () => NOW,
      blocked,
    });

  it("credits a guest named only on the track of a new single, once", async () => {
    await makeUser();
    const albumTracks = vi.fn(async () => [track([wcar, day])]);
    const spotify = { artistAlbums: async () => [oneByOne], albumTracks };
    await sync(spotify);
    await sync(spotify);
    expect(albumTracks).toHaveBeenCalledTimes(1);
    expect(await ReleaseModel.findOne({ id: "obo" }).lean()).toMatchObject({
      artistId: "wcar",
      artistIds: ["wcar", "day"],
      artistName: "We Came As Romans, Dayseeker",
      trackArtists: [wcar, day],
    });
  });

  it("does not look up the tracks of an album", async () => {
    await makeUser();
    const albumTracks = vi.fn(async () => []);
    await sync({ artistAlbums: async () => [album("lp")], albumTracks });
    expect(albumTracks).not.toHaveBeenCalled();
  });

  it("catches up on singles stored before, newest first and capped per sync", async () => {
    await makeUser();
    for (let i = 0; i < TRACK_BACKFILL_PER_SYNC + 1; i++) {
      const dd = String(i + 1).padStart(2, "0");
      await ReleaseModel.create(
        toRelease(
          album(`old${dd}`, {
            album_type: "single",
            total_tracks: 1,
            release_date: `2026-08-${dd}`,
            artists: [wcar],
          }),
          wcar,
          NOW,
        ),
      );
    }
    const albumTracks = vi.fn(async () => [track([wcar, day])]);
    await sync({ artistAlbums: async () => [], albumTracks });
    expect(albumTracks).toHaveBeenCalledTimes(TRACK_BACKFILL_PER_SYNC);
    expect(await ReleaseModel.findOne({ id: "old26" }).lean()).toMatchObject({
      artistIds: ["wcar", "day"],
      trackArtists: [wcar, day],
    });
    expect(
      (await ReleaseModel.findOne({ id: "old01" }).lean())?.trackArtists,
    ).toBeUndefined();
  });

  it("keeps the release credits when the release is gone from Spotify", async () => {
    await makeUser();
    const albumTracks = vi.fn(async () => {
      throw new HttpError({ status: 404, statusText: "Not Found", body: "" });
    });
    await sync({ artistAlbums: async () => [oneByOne], albumTracks });
    expect(await ReleaseModel.findOne({ id: "obo" }).lean()).toMatchObject({
      artistIds: ["wcar"],
      artistName: "We Came As Romans",
      trackArtists: [],
    });
  });

  it("retries the track lookup later after a server or network error", async () => {
    await makeUser();
    const albumTracks = vi.fn(async () => {
      throw new HttpError({ status: 503, statusText: "Unavailable", body: "" });
    });
    await sync({ artistAlbums: async () => [oneByOne], albumTracks });
    const stored = await ReleaseModel.findOne({ id: "obo" }).lean();
    expect(stored).toMatchObject({ artistIds: ["wcar"] });
    expect(stored?.trackArtists).toBeUndefined();
  });

  it("skips track lookups while Spotify blocks every call", async () => {
    await makeUser();
    let blocked = false;
    const albumTracks = vi.fn(async () => []);
    await sync(
      {
        artistAlbums: async () => {
          blocked = true;
          return [oneByOne];
        },
        albumTracks,
      },
      () => blocked,
    );
    expect(albumTracks).not.toHaveBeenCalled();
    expect(
      (await ReleaseModel.findOne({ id: "obo" }).lean())?.trackArtists,
    ).toBeUndefined();
  });
});
