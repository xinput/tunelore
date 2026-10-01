import type { Types } from "mongoose";

import { getAllUsers } from "../database/queries/user";
import { SpotifyAPI, type SpotifyAlbumItem } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { deliverNew, type Notifier } from "./alerts";
import { GlobalModel, ReleaseModel, getGlobal, type Release } from "./models";
import { rebuildWatchlist, watchedIds } from "./watchlist";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ReleaseSpotify = Pick<
  SpotifyAPI,
  "followedArtists" | "artistAlbums"
>;

export type ReleaseSyncDeps = {
  spotifyFor: (userId: string) => ReleaseSpotify;
  notifier: Notifier;
  now: () => Date;
};

/** Placeholder notifier until real delivery lands; swap it here in one place. */
export const logOnlyNotifier: Notifier = async (userId, kind, items) => {
  logger.info(
    `Tunelore would send ${items.length} ${kind} notification(s) to ${userId}`,
  );
};

export const defaultDeps: ReleaseSyncDeps = {
  spotifyFor: (userId) => new SpotifyAPI(userId),
  notifier: logOnlyNotifier,
  now: () => new Date(),
};

export function toRelease(
  item: SpotifyAlbumItem,
  artist: { id: string; name: string },
  now = new Date(),
): Release {
  const type =
    item.album_type === "single" && item.total_tracks > 2
      ? "ep"
      : item.album_type === "single"
        ? "single"
        : "album";
  return {
    id: item.id,
    artistId: artist.id,
    artistName: artist.name,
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

export async function runReleaseSync(
  overrides: Partial<ReleaseSyncDeps> = {},
): Promise<void> {
  const deps = { ...defaultDeps, ...overrides };
  const now = deps.now();
  const global = await getGlobal();
  const since = lookbackDate(global.releasesCheckedAt, now);

  const users = await getAllUsers(false);
  const watched = new Map<string, { userId: Types.ObjectId; ids: string[] }>();
  const artists = new Map<string, { name: string; userId: string }>();

  for (const user of users) {
    try {
      const userId = user._id.toString();
      const wl = await rebuildWatchlist(user._id, deps.spotifyFor(userId), now);
      const ids = watchedIds(wl);
      watched.set(userId, { userId: user._id, ids });
      for (const id of ids) {
        if (!artists.has(id)) {
          artists.set(id, { name: wl.names[id] ?? id, userId });
        }
      }
    } catch (e) {
      logger.error(`Tunelore watchlist failed for user ${user._id}`, e);
    }
  }

  for (const [id, { name, userId }] of artists) {
    try {
      const albums = await deps.spotifyFor(userId).artistAlbums(id);
      for (const item of albums) {
        if (item.release_date < since) {
          continue;
        }
        const { firstSeenAt, ...fields } = toRelease(item, { id, name }, now);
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

  for (const { userId, ids } of watched.values()) {
    try {
      const releases = await ReleaseModel.find({ artistId: { $in: ids } })
        .sort({ releaseDate: -1 })
        .lean();
      await deliverNew(userId, "release", releases, deps.notifier, now);
    } catch (e) {
      logger.error(`Tunelore release delivery failed for user ${userId}`, e);
    }
  }

  await GlobalModel.updateOne(
    { singleton: "global" },
    { $set: { releasesCheckedAt: now } },
  );
}
