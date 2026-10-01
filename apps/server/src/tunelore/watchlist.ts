import type { Types } from "mongoose";

import { ArtistModel } from "../database/Models";
import { HttpError } from "../tools/apis/queueHttpClient";
import type { SpotifyAPI } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { WatchlistModel, type Watchlist } from "./models";
import { getPlayCounts } from "./playCounts";
import { getSettings } from "./settings";

export type FollowSource = Pick<SpotifyAPI, "followedArtists">;

export async function rebuildWatchlist(
  userId: Types.ObjectId,
  spotify: FollowSource,
  now = new Date(),
): Promise<Watchlist> {
  const { scope } = await getSettings(userId);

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

  const counts = await getPlayCounts(userId, scope.windowDays, now);
  const playedIds = [...counts.entries()]
    .filter(([, count]) => count >= scope.playThreshold)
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

export function watchedIds(w: Watchlist): string[] {
  return [...new Set([...w.followedIds, ...w.playedIds])];
}
