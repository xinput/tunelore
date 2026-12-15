import type { Types } from "mongoose";

import { getAllUsers } from "../../database/queries/user";
import { spotifyHttpClientFactory } from "../../tools/apis/queuedHttpClient.providers";
import { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import { wait } from "../../tools/misc";
import { getTuneloreEnv } from "../env";
import type { TlSettings } from "../models";
import { runReleaseSync } from "../releases";
import { getSettings, isWeeklyDue, setWeeklyState } from "../settings";
import { ignoredArtists } from "../untracked";
import { userTimezone } from "../wrapped/period";
import { createDeezerClient, type DeezerClient } from "./deezer";
import { createLastfmClient, type LastfmClient } from "./lastfm";
import { mixWeekly } from "./mix";
import { type PlaylistApi, writeWeeklyPlaylist } from "./playlist";
import { recommendTracks } from "./recommend";
import {
  type AlbumTracksApi,
  fallbackTracks,
  knownArtistKeys,
  playedSince,
  releaseTracks,
  topArtists,
  topTracks,
} from "./sources";
import type { WeeklyTrack } from "./types";

/** Extra fallback candidates, since the mixer drops duplicates. */
const FALLBACK_SLACK = 5;
/** Seeds for recommendations: top artists of the last 28 days. */
const SEED_DAYS = 28;
const SEED_COUNT = 15;
/**
 * Pause between two Spotify searches of the recommendations (1 request each),
 * the same rate the release sync settled on after the 2026-11-02 day-long 429.
 */
export const WEEKLY_PACE_MS = 1500;

export type WeeklySpotify = AlbumTracksApi &
  PlaylistApi &
  Pick<SpotifyAPI, "searchTracks">;

export type WeeklyDeps = {
  spotifyFor(userId: string): WeeklySpotify;
  lastfm: LastfmClient | null;
  deezer: DeezerClient | null;
  random(): number;
  syncReleases(userId: Types.ObjectId): Promise<void>;
  now(): Date;
  /** Waits between two Spotify searches of the recommendations. */
  pause(): Promise<unknown>;
  /** True while a long 429 blocks every Spotify call. */
  blocked(): boolean;
};

export function defaultWeeklyDeps(): WeeklyDeps {
  const key = getTuneloreEnv().LASTFM_API_KEY;
  return {
    spotifyFor: (userId) => new SpotifyAPI(userId),
    lastfm: key ? createLastfmClient(key) : null,
    deezer: createDeezerClient(),
    random: Math.random,
    syncReleases: (userId) => runReleaseSync({}, { userIds: [userId] }),
    now: () => new Date(),
    pause: () => wait(WEEKLY_PACE_MS),
    blocked: () => spotifyHttpClientFactory.blockedForMs() > 0,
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

/** Distinct primary artists of the recommendation tracks, in playlist order. */
function recommendedArtists(
  tracks: WeeklyTrack[],
): TlSettings["weekly"]["lastRecommended"] {
  const seen = new Map<string, string>();
  for (const t of tracks) {
    if (t.source === "recommendation" && t.artistId && !seen.has(t.artistId)) {
      seen.set(t.artistId, t.artistName);
    }
  }
  return [...seen].map(([artistId, artistName]) => ({ artistId, artistName }));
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
    releaseTracks(userId, spotify, now, weekly.releasesCap, deps.random),
  );
  const top = await orEmpty("top tracks", () =>
    topTracks(userId, now, weekly.topCap),
  );
  const remaining = weekly.total - release.length - top.length;

  const { lastfm, deezer } = deps;
  const recommendation =
    (lastfm || deezer) && remaining > 0
      ? await orEmpty("recommendations", async () =>
          recommendTracks(
            {
              seeds: await topArtists(userId, SEED_DAYS, SEED_COUNT, now),
              known: await knownArtistKeys(userId, now),
              ignored: await ignoredArtists(userId),
              played: await playedSince(userId, 90, now),
              limit: remaining,
            },
            {
              lastfm,
              deezer,
              spotify,
              random: () => deps.random(),
              pause: () => deps.pause(),
              blocked: () => deps.blocked(),
            },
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
  await setWeeklyState(userId, {
    lastBuiltAt: now,
    lastRecommended: recommendedArtists(tracks),
  });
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
      if (
        "onlyDue" in options &&
        !isWeeklyDue(weekly, now, userTimezone(user))
      ) {
        continue;
      }
      await buildForUser(user._id, weekly, deps, now);
    } catch (e) {
      logger.error(`Tunelore weekly build failed for user ${user._id}`, e);
    }
  }
}
