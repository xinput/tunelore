import type { Types } from "mongoose";

import { ArtistModel, UserModel } from "../database/Models";
import { HttpError } from "../tools/apis/queueHttpClient";
import type { SpotifyAPI } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { UntrackedArtistModel, WatchlistModel, type Watchlist } from "./models";
import { getPlayCounts } from "./playCounts";
import { getSettings } from "./settings";

export type FollowSource = Pick<SpotifyAPI, "followedArtists">;

export async function rebuildWatchlist(
  userId: Types.ObjectId,
  spotify: FollowSource,
  now = new Date(),
): Promise<Watchlist> {
  const { scope } = await getSettings(userId);
  // Blacklisted and untracked artists get no release or event tracking.
  const user = await UserModel.findById(userId)
    .select({ "settings.blacklistedArtists": 1 })
    .lean();
  const untracked = await UntrackedArtistModel.find({ userId })
    .select({ artistId: 1 })
    .lean();
  const excluded = new Set(untracked.map((u) => u.artistId));
  for (const id of user?.settings?.blacklistedArtists ?? []) {
    excluded.add(id);
  }

  let followed: { id: string; name: string }[] = [];
  let followScopeMissing = false;
  try {
    followed = await spotify.followedArtists();
  } catch (e) {
    if (e instanceof HttpError && e.status === 403) {
      logger.warn(
        `Tunelore: user ${userId.toString()} has not granted user-follow-read; using played artists only`,
      );
      followScopeMissing = true;
    } else {
      throw e;
    }
  }
  followed = followed.filter((a) => !excluded.has(a.id));

  const counts = await getPlayCounts(userId, scope.windowDays, now);
  const playedIds = [...counts.entries()]
    .filter(([id, count]) => count >= scope.playThreshold && !excluded.has(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  const names: Record<string, string> = {};
  for (const a of followed) {
    names[a.id] = a.name;
  }
  const unnamed = playedIds.filter((id) => !(id in names));
  if (unnamed.length > 0) {
    const artists = await ArtistModel.find({ id: { $in: unnamed } }).lean();
    for (const a of artists) {
      names[a.id] = a.name;
    }
  }

  return WatchlistModel.findOneAndUpdate(
    { userId },
    {
      $set: {
        followedIds: followed.map((a) => a.id),
        playedIds,
        names,
        followScopeMissing,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean() as Promise<Watchlist>;
}

/** Stop tracking an artist now, without waiting for the next rebuild. */
export async function unwatchArtist(
  userId: Types.ObjectId,
  artistId: string,
): Promise<void> {
  await WatchlistModel.updateOne(
    { userId },
    { $pull: { followedIds: artistId, playedIds: artistId } },
  );
}

export function watchedIds(w: Watchlist): string[] {
  return [...new Set([...w.followedIds, ...w.playedIds])];
}
