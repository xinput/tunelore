import type { Types } from "mongoose";

import { getAllUsers } from "../database/queries/user";
import { spotifyHttpClientFactory } from "../tools/apis/queuedHttpClient.providers";
import { HttpError } from "../tools/apis/queueHttpClient";
import { SpotifyAPI, type SpotifyAlbumItem } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { wait } from "../tools/misc";
import { deliverNew, type Notifier } from "./alerts";
import {
  GlobalModel,
  ReleaseModel,
  getGlobal,
  releaseArtistIds,
  releasesBy,
  type Release,
  type TlSettings,
} from "./models";
import { notify } from "./notifications";
import {
  getSettings,
  isSlotDue,
  setReleasesAttemptedAt,
  setReleasesSyncedAt,
} from "./settings";
import { rebuildWatchlist, watchedIds } from "./watchlist";
import { userTimezone } from "./wrapped/period";

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Pause between two artists (2 requests each). A burst of a few hundred artists
 * earned a day-long 429 for the whole app on 2026-11-02.
 */
export const RELEASE_PACE_MS = 3000;

/**
 * After a sync that could not fetch every artist, the next one waits this long.
 * An artist that always fails must not refetch the whole watchlist every hour.
 */
export const INCOMPLETE_RETRY_MS = 6 * 60 * 60 * 1000;

/** Singles and EPs stored before track credits get looked up, per sync. */
export const TRACK_BACKFILL_PER_SYNC = 25;

export type ReleaseSpotify = Pick<
  SpotifyAPI,
  "followedArtists" | "artistAlbums" | "albumTracks"
>;

export type ReleaseSyncDeps = {
  spotifyFor: (userId: string) => ReleaseSpotify;
  notifier: Notifier;
  now: () => Date;
  /** Waits between two Spotify lookups (artists, track credits). */
  pause: () => Promise<unknown>;
  /** True while a long 429 blocks every Spotify call. */
  blocked: () => boolean;
};

export const defaultDeps: ReleaseSyncDeps = {
  spotifyFor: (userId) => new SpotifyAPI(userId),
  notifier: notify,
  now: () => new Date(),
  pause: () => wait(RELEASE_PACE_MS),
  blocked: () => spotifyHttpClientFactory.blockedForMs() > 0,
};

export function toRelease(
  item: SpotifyAlbumItem,
  artist: { id: string; name: string },
  now = new Date(),
): Release {
  // A joint release is fetched once per watched artist; credit all of them.
  const credited = item.artists.some((a) => a.id === artist.id)
    ? item.artists
    : [artist, ...item.artists];
  const type =
    item.album_type === "single" && item.total_tracks > 2
      ? "ep"
      : item.album_type === "single"
        ? "single"
        : "album";
  return {
    id: item.id,
    artistId: credited[0]!.id,
    artistIds: credited.map((a) => a.id),
    artistName: credited.map((a) => a.name).join(", "),
    title: item.name,
    type,
    releaseDate: item.release_date,
    spotifyUrl: item.external_urls.spotify,
    spotifyUri: item.uri,
    coverUrl: item.images[0]?.url ?? null,
    firstSeenAt: now,
  };
}

/**
 * Earliest release_date (YYYY-MM-DD, UTC) worth fetching. With a previous
 * check it reaches 7 days behind it: Spotify dates are day-granular and
 * releases can be indexed late, so an exact cutoff would miss them. The
 * overlap is safe because the alert ledger prevents duplicate notifications.
 */
export function lookbackDate(checkedAt: Date | null, now = new Date()): string {
  if (checkedAt) {
    return new Date(checkedAt.getTime() - 7 * DAY_MS)
      .toISOString()
      .slice(0, 10);
  }
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - 3);
  return d.toISOString().slice(0, 10);
}

/**
 * The last day a Spotify release date can mean, as YYYY-MM-DD. Spotify gives
 * year or year-month dates for some releases ("2026", "2026-12"); padding them
 * to the end of the period keeps them recent in a "since" check.
 */
export function releaseDateEnd(date: string): string {
  if (/^\d{4}$/.test(date)) {
    return `${date}-12-31`;
  }
  const month = /^(\d{4})-(\d{2})$/.exec(date);
  if (month) {
    const last = new Date(
      Date.UTC(Number(month[1]), Number(month[2]), 0),
    ).getUTCDate();
    return `${date}-${String(last).padStart(2, "0")}`;
  }
  return date;
}

/** Spotify no longer knows the album or artist: retrying will not help. */
function isGone(e: unknown): boolean {
  return e instanceof HttpError && (e.status === 404 || e.status === 410);
}

export type ReleaseSyncOptions = {
  /** Only users whose release interval has passed (the hourly tick). */
  onlyDue?: boolean;
  /** Only these users, due or not ("Sync now"). */
  userIds?: Types.ObjectId[];
};

type Credit = { id: string; name: string };

/** Credits artists not credited yet, after the ones already credited. */
export function withCredits<
  T extends Pick<Release, "artistId" | "artistIds" | "artistName">,
>(release: T, extra: Credit[]): T {
  const ids = releaseArtistIds(release);
  const added: Credit[] = [];
  for (const a of extra) {
    if (!ids.includes(a.id) && !added.some((b) => b.id === a.id)) {
      added.push(a);
    }
  }
  if (added.length === 0) {
    return { ...release, artistIds: ids };
  }
  return {
    ...release,
    artistIds: [...ids, ...added.map((a) => a.id)],
    artistName: [release.artistName, ...added.map((a) => a.name)].join(", "),
  };
}

/** Every artist on the release's tracks; costs one Spotify request. */
async function lookUpTrackArtists(
  spotify: ReleaseSpotify,
  albumId: string,
  deps: ReleaseSyncDeps,
): Promise<Credit[]> {
  await deps.pause();
  const tracks = await spotify.albumTracks(albumId);
  const artists: Credit[] = [];
  for (const a of tracks.flatMap((t) => t.artists)) {
    if (!artists.some((b) => b.id === a.id)) {
      artists.push({ id: a.id, name: a.name });
    }
  }
  return artists;
}

/**
 * A guest on a single is often credited on the track only, so the release
 * names just the main artist. New singles and EPs get their track artists on
 * first sight; this catches up on the ones stored before, a few per sync.
 */
async function backfillTrackArtists(
  spotify: ReleaseSpotify,
  deps: ReleaseSyncDeps,
): Promise<void> {
  const missing = await ReleaseModel.find({
    type: { $in: ["single", "ep"] },
    trackArtists: { $exists: false },
  })
    .sort({ releaseDate: -1 })
    .limit(TRACK_BACKFILL_PER_SYNC)
    .lean();
  let done = 0;
  for (const r of missing) {
    if (deps.blocked()) break;
    let trackArtists: Credit[] = [];
    try {
      trackArtists = await lookUpTrackArtists(spotify, r.id, deps);
    } catch (e) {
      if (deps.blocked()) break;
      logger.warn(`[tunelore] track credits failed for release ${r.id}`, e);
      // Gone from Spotify: keep the release credits, do not retry. Any other
      // error (5xx, network) is left for a later sync.
      if (!isGone(e)) continue;
    }
    const { artistId, artistIds, artistName } = withCredits(r, trackArtists);
    await ReleaseModel.updateOne(
      { id: r.id },
      { $set: { artistId, artistIds, artistName, trackArtists } },
    );
    done += 1;
  }
  if (missing.length > 0) {
    logger.info(
      `[tunelore] release sync: track credits caught up for ${done} of ${missing.length} releases`,
    );
  }
}

export async function runReleaseSync(
  overrides: Partial<ReleaseSyncDeps> = {},
  options: ReleaseSyncOptions = {},
): Promise<void> {
  const deps = { ...defaultDeps, ...overrides };
  const now = deps.now();
  const global = await getGlobal();

  let users = await getAllUsers(false);
  if (options.userIds) {
    const wanted = new Set(options.userIds.map(String));
    users = users.filter((u) => wanted.has(u._id.toString()));
  }
  const userSettings = new Map<string, TlSettings>();
  for (const user of users) {
    userSettings.set(user._id.toString(), await getSettings(user._id));
  }
  if (options.onlyDue) {
    users = users.filter((u) => {
      const { releases } = userSettings.get(u._id.toString())!;
      const { lastAttemptAt } = releases;
      return (
        isSlotDue(releases, now, userTimezone(u)) &&
        (!lastAttemptAt ||
          now.getTime() - lastAttemptAt.getTime() >= INCOMPLETE_RETRY_MS)
      );
    });
  }
  if (users.length === 0) {
    logger.debug("[tunelore] release sync: no user due");
    return;
  }

  const watched = new Map<
    string,
    { userId: Types.ObjectId; ids: string[]; since: string }
  >();
  const artists = new Map<
    string,
    { name?: string; userId: string; since: string }
  >();

  for (const user of users) {
    try {
      const userId = user._id.toString();
      // Each user looks back from their own last sync (older installs: the global one)
      const since = lookbackDate(
        userSettings.get(userId)!.releases.lastSyncAt ??
          global.releasesCheckedAt,
        now,
      );
      const wl = await rebuildWatchlist(user._id, deps.spotifyFor(userId), now);
      const ids = watchedIds(wl);
      watched.set(userId, { userId: user._id, ids, since });
      for (const id of ids) {
        const known = artists.get(id);
        if (!known) {
          artists.set(id, { name: wl.names[id], userId, since });
        } else if (since < known.since) {
          known.since = since;
        }
      }
    } catch (e) {
      logger.error(`Tunelore watchlist failed for user ${user._id}`, e);
    }
  }

  logger.info(
    `[tunelore] release sync: ${artists.size} artists for ${watched.size} users`,
  );
  let fetched = 0;
  let asked = 0;
  /** Artists fetched (or gone from Spotify); a user's lookback only moves once all of theirs are. */
  const done = new Set<string>();
  for (const [id, { name, userId, since }] of artists) {
    if (deps.blocked()) {
      logger.warn(
        `[tunelore] release sync: Spotify blocks all calls, stopping after ${asked} of ${artists.size} artists`,
      );
      break;
    }
    if (asked > 0) await deps.pause();
    asked += 1;
    try {
      const albums = await deps.spotifyFor(userId).artistAlbums(id);
      fetched += 1;
      done.add(id);
      for (const item of albums) {
        if (releaseDateEnd(item.release_date) < since) {
          continue;
        }
        // Played artists may have no name in the watchlist; never show an id.
        const artistName =
          name ?? item.artists.find((a) => a.id === id)?.name ?? id;
        const release = toRelease(item, { id, name: artistName }, now);
        let trackArtists: Credit[] | undefined;
        if (release.type !== "album") {
          trackArtists = (
            await ReleaseModel.findOne({ id: item.id }, { trackArtists: 1 })
              .lean()
              .exec()
          )?.trackArtists;
          if (!trackArtists && !deps.blocked()) {
            try {
              trackArtists = await lookUpTrackArtists(
                deps.spotifyFor(userId),
                item.id,
                deps,
              );
            } catch (e) {
              // Left for the backfill to try again.
              logger.warn(
                `[tunelore] track credits failed for release ${item.id}`,
                e,
              );
            }
          }
        }
        const { firstSeenAt, ...fields } = trackArtists
          ? { ...withCredits(release, trackArtists), trackArtists }
          : release;
        await ReleaseModel.updateOne(
          { id: item.id },
          { $set: fields, $setOnInsert: { firstSeenAt } },
          { upsert: true },
        );
      }
    } catch (e) {
      if (isGone(e)) done.add(id);
      logger.error(`Tunelore release fetch failed for artist ${id}`, e);
    }
  }
  const complete = [...artists.keys()].every((id) => done.has(id));
  if (!complete) {
    logger.warn(
      `[tunelore] release sync: ${artists.size - done.size} artists not fetched; their users keep the previous lookback`,
    );
  }

  // Spotify outage: a first baseline now would be empty and later alert all.
  const allFailed = artists.size > 0 && fetched === 0;
  if (allFailed) {
    logger.warn(
      "Tunelore: release fetch failed for every artist; keeping baselines open and the lookback unchanged",
    );
  }

  const [first] = watched.keys();
  if (!allFailed && first && !deps.blocked()) {
    try {
      await backfillTrackArtists(deps.spotifyFor(first), deps);
    } catch (e) {
      logger.error("Tunelore track credit backfill failed", e);
    }
  }

  for (const { userId, ids, since } of watched.values()) {
    try {
      if (
        allFailed &&
        (await getSettings(userId)).baselineAt.releases === null
      ) {
        continue;
      }
      const releases = await ReleaseModel.find(releasesBy(ids))
        .sort({ releaseDate: -1 })
        .lean();
      const { baseline, sent } = await deliverNew(
        userId,
        "release",
        releases,
        deps.notifier,
        now,
        // Stored for another user, or before this one followed the artist
        (r) => releaseDateEnd((r as Release).releaseDate) < since,
      );
      // A skipped or failed artist would fall out of the next lookback.
      if (ids.every((id) => done.has(id))) {
        await setReleasesSyncedAt(userId, now);
      } else if (!deps.blocked()) {
        await setReleasesAttemptedAt(userId, now);
      }
      logger.info(
        `[tunelore] release sync for user ${userId}: ${ids.length} artists, ${releases.length} releases, ${baseline ? "baseline written" : `${sent} new`}`,
      );
    } catch (e) {
      logger.error(`Tunelore release delivery failed for user ${userId}`, e);
    }
  }

  if (complete) {
    await GlobalModel.updateOne(
      { singleton: "global" },
      { $set: { releasesCheckedAt: now } },
    );
  }
}
