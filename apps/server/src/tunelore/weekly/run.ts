import type { Types } from "mongoose";

import { getAllUsers } from "../../database/queries/user";
import { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import { getTuneloreEnv } from "../env";
import type { TlSettings } from "../models";
import { runReleaseSync } from "../releases";
import { getSettings, isWeeklyDue, setWeeklyState } from "../settings";
import { createLastfmClient, type LastfmClient, similarTracks } from "./lastfm";
import { mixWeekly } from "./mix";
import { type PlaylistApi, writeWeeklyPlaylist } from "./playlist";
import {
  type AlbumTracksApi,
  fallbackTracks,
  playedSince,
  releaseTracks,
  topArtistNames,
  topTracks,
} from "./sources";
import type { WeeklyTrack } from "./types";

/** Extra fallback candidates, since the mixer drops duplicates. */
const FALLBACK_SLACK = 5;

export type WeeklySpotify = AlbumTracksApi &
  PlaylistApi &
  Pick<SpotifyAPI, "searchTracks">;

export type WeeklyDeps = {
  spotifyFor(userId: string): WeeklySpotify;
  lastfm: LastfmClient | null;
  syncReleases(userId: Types.ObjectId): Promise<void>;
  now(): Date;
};

export function defaultWeeklyDeps(): WeeklyDeps {
  const key = getTuneloreEnv().LASTFM_API_KEY;
  return {
    spotifyFor: (userId) => new SpotifyAPI(userId),
    lastfm: key ? createLastfmClient(key) : null,
    syncReleases: (userId) => runReleaseSync({}, { userIds: [userId] }),
    now: () => new Date(),
  };
}

/** A failing source is logged and contributes nothing. */
async function orEmpty(
  what: string,
  load: () => Promise<WeeklyTrack[]>,
): Promise<WeeklyTrack[]> {
  try {
    return await load();
  } catch (e) {
    logger.warn(`Tunelore weekly: ${what} failed`, e);
    return [];
  }
}

async function buildForUser(
  userId: Types.ObjectId,
  weekly: TlSettings["weekly"],
  deps: WeeklyDeps,
  now: Date,
): Promise<void> {
  await setWeeklyState(userId, { lastAttemptAt: now });
  const spotify = deps.spotifyFor(userId.toString());
  try {
    // Friday's releases must be stored even if the user's release interval is long.
    await deps.syncReleases(userId);
  } catch (e) {
    logger.warn(
      "Tunelore weekly: release sync failed, using stored releases",
      e,
    );
  }

  const release = await orEmpty("releases", () =>
    releaseTracks(userId, spotify, now, weekly.releasesCap),
  );
  const top = await orEmpty("top tracks", () =>
    topTracks(userId, now, weekly.topCap),
  );
  const remaining = weekly.total - release.length - top.length;

  const lastfm = deps.lastfm;
  const recommendation =
    lastfm && remaining > 0
      ? await orEmpty("Last.fm recommendations", async () =>
          similarTracks(
            {
              seeds: await topArtistNames(userId, 28, 5, now),
              played: await playedSince(userId, 90, now),
              limit: remaining,
            },
            { lastfm, spotify },
          ),
        )
      : [];
  const missing = remaining - recommendation.length;
  const fallback =
    missing > 0
      ? await orEmpty("fallback", () =>
          fallbackTracks(userId, spotify, now, missing + FALLBACK_SLACK),
        )
      : [];

  const tracks = mixWeekly({ release, top, recommendation, fallback }, weekly);
  await writeWeeklyPlaylist(userId, spotify, tracks, weekly.playlistId, now);
  await setWeeklyState(userId, { lastBuiltAt: now });
  logger.info(
    `[tunelore] weekly playlist for user ${userId}: ${tracks.length} tracks`,
  );
}

/**
 * Builds the weekly playlist for every user who is due, or for the given
 * users regardless of schedule ("Rebuild now"). One user's failure is logged
 * and does not stop the others.
 */
export async function runWeeklyBuild(
  deps: WeeklyDeps,
  options: { onlyDue: true } | { userIds: Types.ObjectId[] },
): Promise<void> {
  const now = deps.now();
  let users = await getAllUsers(false);
  if ("userIds" in options) {
    const wanted = new Set(options.userIds.map(String));
    users = users.filter((u) => wanted.has(u._id.toString()));
  }
  for (const user of users) {
    try {
      const { weekly } = await getSettings(user._id);
      if ("onlyDue" in options && !isWeeklyDue(weekly, now)) {
        continue;
      }
      await buildForUser(user._id, weekly, deps, now);
    } catch (e) {
      logger.error(`Tunelore weekly build failed for user ${user._id}`, e);
    }
  }
}
