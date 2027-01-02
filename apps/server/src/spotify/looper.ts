import { MongoServerSelectionError } from "mongodb";

import { getCloseTrackId, getUser, getUserCount } from "../database";
import { Infos } from "../database/schemas/info";
import { RecentlyPlayedTrack } from "../database/schemas/track";
import { User } from "../database/schemas/user";
import { spotifyHttpClientFactory } from "../tools/apis/queuedHttpClient.providers";
import { HttpError, requestBudget } from "../tools/apis/queueHttpClient";
import {
  isLoginError,
  SpotifyAPI,
  SpotifyLoginError,
} from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { retryPromise, wait } from "../tools/misc";
import { PAUSED, recordHealth } from "../tunelore/health";
import { estimatePlayedRange } from "../tunelore/playedTime";
import { getTracksAlbumsArtists, storeIterationOfLoop } from "./dbTools";
import { PollScheduler } from "./pollSchedule";

const RETRY = 10;

/** Polls one user; returns the newest played_at it saw (ms), if any. */
const loop = async (user: User): Promise<number | undefined> => {
  logger.info(`[${user.username}]: refreshing...`);

  if (!user.accessToken) {
    // Thrown so Settings → Admin → Health shows the user as failing.
    throw new SpotifyLoginError(
      "No access token, the user must log in to Spotify again",
    );
  }

  const url = `/me/player/recently-played?after=${
    user.lastTimestamp - 1000 * 60 * 60 * 2
  }`;
  const spotifyApi = new SpotifyAPI(user._id.toString());

  const items: RecentlyPlayedTrack[] = [];
  let nextUrl = url;

  do {
    const response = await retryPromise(
      () => spotifyApi.raw(nextUrl),
      RETRY,
      30,
      // Retrying a broken login would hold up everyone else's poll
      (e) => !isLoginError(e),
    );
    const { data } = response;
    items.push(...data.items);
    nextUrl = data.next;
  } while (nextUrl);

  const lastTimestamp = Date.now();

  if (items.length === 0) {
    logger.info(`[${user.username}]: no new music`);
    return undefined;
  }
  const latestPlayAt = Math.max(
    ...items.map((e) => new Date(e.played_at).getTime()),
  );

  const spotifyTracks = items.map((e) => e.track);
  const { tracks, albums, artists } = await getTracksAlbumsArtists(
    user._id.toString(),
    spotifyTracks,
  );
  const infos: Omit<Infos, "owner">[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const date = new Date(item.played_at);
    const duplicate = await getCloseTrackId(
      user._id.toString(),
      item.track.id,
      date,
      30,
    );
    if (duplicate.length === 0) {
      const isBlacklisted = user.settings.blacklistedArtists.find(
        (a) => a === item.track.artists[0]?.id,
      );
      const [primaryArtist] = item.track.artists;
      if (!primaryArtist) {
        continue;
      }
      infos.push({
        played_at: new Date(item.played_at),
        durationMs: item.track.duration_ms,
        albumId: item.track.album.id,
        primaryArtistId: primaryArtist.id,
        artistIds: item.track.artists.map((e) => e.id),
        id: item.track.id,
        ...(isBlacklisted ? { blacklistedBy: "artist" } : {}),
      });
    }
  }
  await storeIterationOfLoop(
    user._id.toString(),
    lastTimestamp,
    tracks,
    albums,
    artists,
    infos,
  );
  if (infos.length > 0) {
    const times = infos.map((i) => i.played_at.getTime());
    await estimatePlayedRange(
      user._id,
      new Date(Math.min(...times)),
      new Date(Math.max(...times)),
    );
  }
  logger.info(
    `[${user.username}]: ${tracks.length} tracks, ${albums.length} albums, ${artists.length} artists`,
  );
  return latestPlayAt;
};

const WAIT_MS = 120 * 1000;
const pollScheduler = new PollScheduler();

export const dbLoop = async () => {
  // return;

  while (true) {
    try {
      const nbUsers = await getUserCount();
      logger.info(`[DbLoop] starting for ${nbUsers} users`);
      for (let i = 0; i < nbUsers; i += 1) {
        const users = await getUser(i);
        for (const us of users) {
          const userId = us._id.toString();
          if (!pollScheduler.shouldPoll(userId)) {
            logger.debug(`[${us.username}]: idle, skipping this tick`);
            continue;
          }
          const health = { kind: "user" as const, label: us.username };
          // During a Spotify block every poll fails after 10 retries; skip
          // it instead, and catch up from recently-played afterwards.
          if (spotifyHttpClientFactory.blockedForMs() > 0) {
            await recordHealth(`poll:${userId}`, PAUSED, health);
            continue;
          }
          try {
            pollScheduler.polled(
              userId,
              await requestBudget.run("poll", () => loop(us)),
            );
            await recordHealth(`poll:${userId}`, undefined, health);
          } catch (error) {
            logger.error(`[${us.username}]: Error during refresh`, error);
            // Counts as a poll, so the next one waits for the idle interval
            if (isLoginError(error)) pollScheduler.polled(userId, undefined);
            // A Spotify block hits every user at once: recorded as paused,
            // not as a failure, so it does not alert once per user.
            await recordHealth(
              `poll:${userId}`,
              error instanceof HttpError && error.status === 429
                ? PAUSED
                : (error ?? new Error("unknown error")),
              health,
            );
            if (error instanceof HttpError) {
              logger.info("Response of failed request", error.message);
              continue;
            }
            logger.info(
              "There appears to be issues with either your internet connection or Spotify",
            );
          }
        }
      }
    } catch (error) {
      logger.error(error);
      if (error instanceof MongoServerSelectionError) {
        logger.error("Exiting because mongo is unreachable");
        process.exit(1);
      }
    }
    await wait(WAIT_MS);
  }
};
