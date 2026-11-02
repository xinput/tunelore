/**
 * Track lookups for the history importers. Spotify dropped the batch track
 * endpoint for development-mode apps, so every unknown track costs one request:
 * tracks already in the database are taken from there, the rest are asked one by
 * one at low priority and a fixed pace, and a 429 waits for Retry-After instead
 * of marking the track as gone.
 */
import { TrackModel } from "../database/Models";
import type { SpotifyTrack } from "../database/schemas/track";
import { HttpError } from "../tools/apis/queueHttpClient";
import { logger } from "../tools/logger";
import { wait } from "../tools/misc";

/** Pause between two Spotify lookups of one import. */
export const LOOKUP_PACE_MS = 1000;
/** Retries of a lookup that failed with something other than a 429. */
const ERROR_RETRIES = 5;
const ERROR_WAIT_MS = 30_000;
/** Without a Retry-After header. */
const DEFAULT_429_WAIT_MS = 30_000;

/**
 * Tracks the database already knows, shaped like a Spotify track. The importers
 * only read ids, name and duration from it, and getTracksAlbumsArtists then finds
 * the track stored and asks Spotify nothing.
 */
export async function knownTracks(
  ids: string[],
): Promise<Map<string, SpotifyTrack>> {
  const stored = await TrackModel.find({ id: { $in: ids } }).lean();
  return new Map(
    stored.map((t) => [
      t.id,
      {
        ...t,
        album: { id: t.album },
        artists: t.artists.map((id) => ({ id, name: "" })),
      } as unknown as SpotifyTrack,
    ]),
  );
}

export type LookupDeps = {
  lookup: (id: string) => Promise<SpotifyTrack | null>;
  sleep?: (ms: number) => Promise<unknown>;
  /** Shown in the log while waiting, e.g. "450/223966". */
  progress?: () => string;
};

/** One track from Spotify; null when it no longer exists. Waits out 429s. */
export async function lookupTrack(
  id: string,
  { lookup, sleep = wait, progress = () => "" }: LookupDeps,
): Promise<SpotifyTrack | null> {
  let errors = 0;
  for (;;) {
    try {
      return await lookup(id);
    } catch (e) {
      if (e instanceof HttpError && e.status === 429) {
        const ms = e.retryAfterMs ?? DEFAULT_429_WAIT_MS;
        logger.warn(
          `[import] Spotify rate limit, waiting ${Math.ceil(ms / 1000)} s (${progress()})`,
        );
        await sleep(ms);
        continue;
      }
      errors += 1;
      if (errors > ERROR_RETRIES) throw e;
      logger.warn(
        `[import] Track lookup ${id} failed (${errors}/${ERROR_RETRIES}), retrying in ${ERROR_WAIT_MS / 1000} s`,
        e,
      );
      await sleep(ERROR_WAIT_MS);
    }
  }
}

/**
 * Database first, then Spotify one by one. The result has the order of `ids`;
 * undefined marks a track Spotify does not have anymore.
 */
export async function lookupTracks(
  ids: string[],
  deps: LookupDeps,
): Promise<(SpotifyTrack | undefined)[]> {
  const known = await knownTracks(ids);
  const result: (SpotifyTrack | undefined)[] = [];
  const sleep = deps.sleep ?? wait;
  let asked = 0;
  for (const id of ids) {
    const hit = known.get(id);
    if (hit) {
      result.push(hit);
      continue;
    }
    if (asked > 0) await sleep(LOOKUP_PACE_MS);
    asked += 1;
    result.push((await lookupTrack(id, deps)) ?? undefined);
  }
  logger.info(
    `[import] ${ids.length} tracks: ${known.size} from the database, ${asked} from Spotify (${deps.progress?.() ?? ""})`,
  );
  return result;
}
