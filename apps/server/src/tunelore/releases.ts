import type { Types } from "mongoose";

import { getAllUsers } from "../database/queries/user";
import { spotifyHttpClientFactory } from "../tools/apis/queuedHttpClient.providers";
import { SpotifyAPI, type SpotifyAlbumItem } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { wait } from "../tools/misc";
import { deliverNew, type Notifier } from "./alerts";
import {
  GlobalModel,
  ReleaseModel,
  getGlobal,
  releasesBy,
  type Release,
  type TlSettings,
} from "./models";
import { notify } from "./notifications";
import { getSettings, isIntervalDue, setReleasesSyncedAt } from "./settings";
import { rebuildWatchlist, watchedIds } from "./watchlist";

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Pause between two artists (2 requests each). A burst of a few hundred artists
 * earned a day-long 429 for the whole app on 2026-11-02.
 */
export const RELEASE_PACE_MS = 3000;

export type ReleaseSpotify = Pick<
  SpotifyAPI,
  "followedArtists" | "artistAlbums"
>;

export type ReleaseSyncDeps = {
  spotifyFor: (userId: string) => ReleaseSpotify;
  notifier: Notifier;
  now: () => Date;
  /** Waits between two artists. */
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

export type ReleaseSyncOptions = {
  /** Only users whose release interval has passed (the hourly tick). */
  onlyDue?: boolean;
  /** Only these users, due or not ("Sync now"). */
  userIds?: Types.ObjectId[];
};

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
    users = users.filter((u) =>
      isIntervalDue(userSettings.get(u._id.toString())!.releases, now),
    );
  }
  if (users.length === 0) {
    logger.debug("[tunelore] release sync: no user due");
    return;
  }

  const watched = new Map<string, { userId: Types.ObjectId; ids: string[] }>();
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
      watched.set(userId, { userId: user._id, ids });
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
      for (const item of albums) {
        if (item.release_date < since) {
          continue;
        }
        // Played artists may have no name in the watchlist; never show an id.
        const artistName =
          name ?? item.artists.find((a) => a.id === id)?.name ?? id;
        const { firstSeenAt, ...fields } = toRelease(
          item,
          { id, name: artistName },
          now,
        );
        await ReleaseModel.updateOne(
          { id: item.id },
          { $set: fields, $setOnInsert: { firstSeenAt } },
          { upsert: true },
        );
      }
    } catch (e) {
      logger.error(`Tunelore release fetch failed for artist ${id}`, e);
    }
  }

  // Spotify outage: a first baseline now would be empty and later alert all.
  const allFailed = artists.size > 0 && fetched === 0;
  if (allFailed) {
    logger.warn(
      "Tunelore: release fetch failed for every artist; keeping baselines open and the lookback unchanged",
    );
  }

  for (const { userId, ids } of watched.values()) {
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
      );
      if (!allFailed) await setReleasesSyncedAt(userId, now);
      logger.info(
        `[tunelore] release sync for user ${userId}: ${ids.length} artists, ${releases.length} releases, ${baseline ? "baseline written" : `${sent} new`}`,
      );
    } catch (e) {
      logger.error(`Tunelore release delivery failed for user ${userId}`, e);
    }
  }

  if (!allFailed) {
    await GlobalModel.updateOne(
      { singleton: "global" },
      { $set: { releasesCheckedAt: now } },
    );
  }
}
