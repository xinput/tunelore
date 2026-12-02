/**
 * History imports without Spotify lookups. Spotify dropped the batch track
 * endpoint for development-mode apps, so every unknown track costs one request
 * (plus its album and artists), and a large history runs into the daily quota,
 * which blocks the whole app for up to a day.
 *
 * The import therefore stores plays of known tracks at once and parks the rest
 * as pending plays. enrichPendingPlays then looks those tracks up, most-played
 * first, only while its own Spotify requests of the last hour stay below 1/24
 * of IMPORT_SPOTIFY_REQUESTS_PER_DAY, and stops at the first 429. Each run
 * (every 10 minutes) spends at most 1/6 of that hour's share, so the lookups
 * are spread over the hour instead of one burst followed by 50 idle minutes
 * (the hour is a sliding window: a burst only frees up an hour later). When
 * that share cannot pay for the dearest lookup, runs only keep to the hourly
 * budget, or the import would never move (see importBudget). Other
 * traffic (polling, release radar) does not count: it would leave the import
 * nothing, and it goes first in the queue anyway. Plays from the
 * account-data export have no track id; theirs is a search key (nameMatch.ts)
 * and Spotify is searched instead.
 */
import { Types } from "mongoose";

import { addTrackIdsToUser, storeFirstListenedAtIfLess } from "../database";
import { InfosModel, TrackModel } from "../database/Models";
import type { Infos } from "../database/schemas/info";
import type { SpotifyTrack } from "../database/schemas/track";
import {
  getTracksAlbumsArtists,
  storeTrackAlbumArtist,
} from "../spotify/dbTools";
import { spotifyHttpClientFactory } from "../tools/apis/queuedHttpClient.providers";
import {
  HttpError,
  IMPORT_BUDGET,
  requestBudget,
} from "../tools/apis/queueHttpClient";
import { SpotifyAPI } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import { beforeParenthesis, removeDiacritics, wait } from "../tools/misc";
import { getTuneloreEnv } from "./env";
import { PendingPlayModel } from "./models";
import { isSearchKey } from "./nameMatch";
import { estimatePlayedRange } from "./playedTime";

export type ImportedPlay = {
  trackId: string;
  playedAt: Date;
  trackName: string;
  artistName: string;
  /** Other versions of the track; a stored play of one is a duplicate. */
  sameAs?: string[];
  /** How long it ran, from the export; stored as an exact msPlayed. */
  msPlayed?: number;
};

/** What a play needs from its track. */
type PlayTrack = {
  id: string;
  album: string;
  artists: string[];
  duration_ms: number;
};

/** Plays of the same track this close together count as one. */
const DUPLICATE_WINDOW_S = 60;
/** Requests one track can cost: the track, its album, its artist. */
export const REQUESTS_PER_TRACK = 3;
/** A searched track: up to two searches, its album, its artist. */
export const REQUESTS_PER_SEARCH = 4;
/** Pause between two track lookups of one run. */
export const LOOKUP_PACE_MS = 2000;
const HOUR_MS = 60 * 60 * 1000;
/** Minutes between two enrichPendingPlays runs; the scheduler's tick is built from it. */
export const PENDING_PLAYS_EVERY_MINUTES = 10;
export const RUNS_PER_HOUR = 60 / PENDING_PLAYS_EVERY_MINUTES;
/** Tracks looked at per run; the hourly budget usually stops a run earlier. */
const TRACKS_PER_RUN = 200;
/**
 * Failed lookups in a row that end a run. A broken token (e.g. invalid_client
 * after a Spotify app change) fails every lookup; without this the run burnt
 * the hourly budget on failed token refreshes in seconds.
 */
export const MAX_FAILURES_IN_A_ROW = 3;

export type StoreResult = {
  stored: number;
  waiting: number;
  duplicates: number;
};

async function toInfos(
  owner: string,
  plays: ImportedPlay[],
  tracks: Map<string, PlayTrack>,
) {
  const infos: Omit<Infos, "owner">[] = [];
  const unknown: ImportedPlay[] = [];
  let duplicates = 0;
  for (const play of plays) {
    const track = tracks.get(play.trackId);
    if (!track) {
      unknown.push(play);
      continue;
    }
    const [primaryArtistId] = track.artists;
    if (!primaryArtistId) continue;
    const t = play.playedAt.getTime();
    const window = DUPLICATE_WINDOW_S * 1000;
    const ids = [track.id, ...(play.sameAs ?? [])];
    if (
      infos.some(
        (i) =>
          ids.includes(i.id) && Math.abs(i.played_at.getTime() - t) <= window,
      )
    ) {
      duplicates += 1;
      continue;
    }
    const stored = await InfosModel.findOne({
      owner: new Types.ObjectId(owner),
      id: { $in: ids },
      played_at: { $gt: new Date(t - window), $lt: new Date(t + window) },
    })
      .select({ _id: 1 })
      .lean();
    if (stored) {
      duplicates += 1;
      // The export knows how long the stored (polled) play really ran.
      if (play.msPlayed !== undefined) {
        await InfosModel.updateOne(
          { _id: stored._id },
          { $set: { msPlayed: play.msPlayed, msPlayedExact: true } },
        );
      }
      continue;
    }
    infos.push({
      played_at: play.playedAt,
      id: track.id,
      primaryArtistId,
      albumId: track.album,
      artistIds: track.artists,
      durationMs: track.duration_ms,
      ...(play.msPlayed !== undefined
        ? { msPlayed: play.msPlayed, msPlayedExact: true }
        : {}),
    });
  }
  return { infos, unknown, duplicates };
}

async function addInfos(owner: string, infos: Omit<Infos, "owner">[]) {
  if (infos.length === 0) return;
  await addTrackIdsToUser(owner, infos);
  const first = infos.reduce((a, b) => (b.played_at < a.played_at ? b : a));
  const last = infos.reduce((a, b) => (b.played_at > a.played_at ? b : a));
  await storeFirstListenedAtIfLess(owner, first.played_at);
  // New plays change the estimates of their neighbours.
  await estimatePlayedRange(owner, first.played_at, last.played_at);
}

/** Pending plays already parked (a re-upload) are skipped by the unique index. */
async function park(owner: string, plays: ImportedPlay[]) {
  if (plays.length === 0) return;
  try {
    await PendingPlayModel.insertMany(
      plays.map((p) => ({ ...p, owner: new Types.ObjectId(owner) })),
      { ordered: false },
    );
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
  }
}

/**
 * Stores plays of tracks the database knows and parks the others as pending.
 * Asks Spotify nothing.
 */
export async function storePlays(
  owner: string,
  plays: ImportedPlay[],
): Promise<StoreResult> {
  const ids = [...new Set(plays.map((p) => p.trackId))];
  const stored = await TrackModel.find({ id: { $in: ids } }).lean();
  const tracks = new Map<string, PlayTrack>(stored.map((t) => [t.id, t]));
  const { infos, unknown, duplicates } = await toInfos(owner, plays, tracks);
  await addInfos(owner, infos);
  await park(owner, unknown);
  return { stored: infos.length, waiting: unknown.length, duplicates };
}

export type EnrichDeps = {
  /** null when Spotify does not have the track anymore. */
  lookup: (owner: string, trackId: string) => Promise<SpotifyTrack | null>;
  /** The best match for the names; null when Spotify finds nothing. */
  search: (
    owner: string,
    trackName: string,
    artistName: string,
  ) => Promise<SpotifyTrack | null>;
  /** Stores the track with its album and artists. */
  storeTrack: (owner: string, track: SpotifyTrack) => Promise<void>;
  /**
   * Import requests left this hour, ms until a long 429 ends, the most one
   * run may spend (unset: no limit per run), and the import requests sent
   * since `runStartedAt` (unset: the loop counts each lookup's worst case).
   */
  budget: (runStartedAt: number) => {
    left: number;
    blockedMs: number;
    perRun?: number;
    spentThisRun?: number;
  };
  sleep?: (ms: number) => Promise<unknown>;
};

/** requestBudget name of the import's Spotify requests. */
export { IMPORT_BUDGET };

/** Runs `fn` with its Spotify requests counted toward the import budget. */
const asImport = <T>(fn: () => Promise<T>) =>
  requestBudget.run(IMPORT_BUDGET, fn);

export type ImportBudget = {
  /** IMPORT_SPOTIFY_REQUESTS_PER_DAY. */
  perDay: number;
  /** The import's share of one sliding hour. */
  perHour: number;
  /** The most one run may spend; null: runs only keep to the hourly share. */
  perRun: number | null;
};

/**
 * The import's request budget. A run stops at the first lookup its share
 * cannot pay for, so a share below the dearest lookup (a search) would stop
 * every run at the first search and the import would never finish; such small
 * budgets keep to the hourly share only.
 */
export function importBudget(
  perDay = getTuneloreEnv().IMPORT_SPOTIFY_REQUESTS_PER_DAY,
): ImportBudget {
  const perHour = Math.ceil(perDay / 24);
  const perRun = Math.ceil(perHour / RUNS_PER_HOUR);
  return {
    perDay,
    perHour,
    perRun: perRun >= REQUESTS_PER_SEARCH ? perRun : null,
  };
}

/**
 * Tracks that `requests` pay for: a lookup only starts while its worst case
 * still fits, and costs `avgCost` on average.
 */
function tracksFor(requests: number, avgCost: number, worstCost: number) {
  if (requests < worstCost) return 0;
  return Math.floor((requests - worstCost) / avgCost) + 1;
}

/** Tracks the import looks up per hour at `budget` and `avgCost` requests each. */
export function tracksPerHour(budget: ImportBudget, avgCost: number) {
  const cost = Math.max(1, avgCost);
  const worst =
    cost > REQUESTS_PER_TRACK ? REQUESTS_PER_SEARCH : REQUESTS_PER_TRACK;
  const hourly = tracksFor(budget.perHour, cost, worst);
  if (budget.perRun === null) return hourly;
  return Math.min(
    hourly,
    RUNS_PER_HOUR * tracksFor(budget.perRun, cost, worst),
  );
}

export function defaultEnrichDeps(): EnrichDeps {
  const { perHour, perRun } = importBudget();
  return {
    lookup: (owner, trackId) =>
      asImport(() => new SpotifyAPI(owner).lookupTrack(trackId)),
    search: (owner, trackName, artistName) =>
      asImport(() => searchTrack(owner, trackName, artistName)),
    storeTrack: (owner, track) => asImport(() => storeTrack(owner, track)),
    budget: (runStartedAt) => ({
      left:
        perHour - spotifyHttpClientFactory.sentWithin(HOUR_MS, IMPORT_BUDGET),
      blockedMs: spotifyHttpClientFactory.blockedForMs(),
      perRun: perRun ?? undefined,
      // sentWithin counts requests after now - window: from runStartedAt on.
      spentThisRun: spotifyHttpClientFactory.sentWithin(
        Date.now() - runStartedAt + 1,
        IMPORT_BUDGET,
      ),
    }),
  };
}

async function searchTrack(
  owner: string,
  trackName: string,
  artistName: string,
): Promise<SpotifyTrack | null> {
  const api = new SpotifyAPI(owner);
  const track = removeDiacritics(trackName);
  const artist = removeDiacritics(artistName);
  const found = await api.searchTrack(track, artist);
  if (found) return found;
  // The upstream importer's second try: without "(feat. …)" and the like.
  const shortTrack = removeDiacritics(beforeParenthesis(trackName));
  const shortArtist = removeDiacritics(beforeParenthesis(artistName));
  if (shortTrack === track && shortArtist === artist) return null;
  return api.searchTrack(shortTrack, shortArtist);
}

async function storeTrack(owner: string, track: SpotifyTrack) {
  const related = await getTracksAlbumsArtists(owner, [track], false);
  // getAlbum/getArtist swallow errors: a 429 on them would store the
  // track without its album or artist. Keep the plays pending instead.
  const blockedMs = spotifyHttpClientFactory.blockedForMs();
  if (blockedMs > 0) {
    throw new HttpError({
      status: 429,
      statusText: "Too Many Requests",
      body: "",
      retryAfterMs: blockedMs,
    });
  }
  await storeTrackAlbumArtist(related);
}

type Lookup = {
  at: number;
  /** Requests the lookup sent; only set for found tracks. */
  requests?: number;
};

/** Finished lookups of the last 24 hours (found or gone), oldest first. */
const lookups: Lookup[] = [];

function noteLookup(requests?: number, now = Date.now()) {
  lookups.push({ at: now, requests });
  const firstKept = lookups.findIndex((l) => l.at >= now - 24 * HOUR_MS);
  if (firstKept > 0) lookups.splice(0, firstKept);
}

/**
 * Tracks looked up within the last `windowMs`, and the average requests of
 * those Spotify still had (null before any); counts start at the last restart.
 */
export function lookupStats(windowMs: number, now = Date.now()) {
  const recent = lookups.filter((l) => l.at >= now - windowMs);
  const found = recent.filter((l) => l.requests !== undefined);
  const requests = found.reduce((sum, l) => sum + l.requests!, 0);
  return {
    tracks: recent.length,
    found: found.length,
    requestsPerFound: found.length > 0 ? requests / found.length : null,
  };
}

/** For tests. */
export function clearLookupStats() {
  lookups.length = 0;
}

export type EnrichResult = {
  looked: number;
  added: number;
  gone: number;
  waiting: number;
  stoppedBy: "done" | "budget" | "rate limit" | "errors";
};

/** Turns the pending plays of one looked-up track into plays, for every owner. */
async function resolveTrack(trackId: string, track: SpotifyTrack) {
  const pending = await PendingPlayModel.find({ trackId }).lean();
  const playTrack: PlayTrack = {
    id: track.id,
    album: track.album.id,
    artists: track.artists.map((a) => a.id),
    duration_ms: track.duration_ms,
  };
  const byOwner = new Map<string, ImportedPlay[]>();
  for (const p of pending) {
    const owner = p.owner.toString();
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), p]);
  }
  let added = 0;
  for (const [owner, plays] of byOwner) {
    const { infos } = await toInfos(
      owner,
      plays,
      new Map([[trackId, playTrack]]),
    );
    await addInfos(owner, infos);
    added += infos.length;
  }
  await PendingPlayModel.deleteMany({
    _id: { $in: pending.map((p) => p._id) },
  });
  return added;
}

/**
 * Looks up the tracks of pending plays, most-played first, while the hourly
 * budget lasts. Stops at a 429; the next run continues.
 */
export async function enrichPendingPlays(
  deps: EnrichDeps = defaultEnrichDeps(),
): Promise<EnrichResult> {
  const sleep = deps.sleep ?? wait;
  const result: EnrichResult = {
    looked: 0,
    added: 0,
    gone: 0,
    waiting: 0,
    stoppedBy: "done",
  };
  const next = await PendingPlayModel.aggregate<{
    _id: string;
    owner: Types.ObjectId;
    trackName: string;
    artistName: string;
  }>([
    {
      $group: {
        _id: "$trackId",
        plays: { $sum: 1 },
        owner: { $first: "$owner" },
        trackName: { $first: "$trackName" },
        artistName: { $first: "$artistName" },
      },
    },
    { $sort: { plays: -1, _id: 1 } },
    { $limit: TRACKS_PER_RUN },
  ]).allowDiskUse(true);
  if (next.length === 0) return result;

  let tried = 0;
  let failuresInARow = 0;
  let skipped = false;
  const runStartedAt = Date.now();
  // Requests sent this run: measured when the deps can, else the worst cases.
  let estimated = 0;
  const spent = () => deps.budget(runStartedAt).spentThisRun ?? estimated;
  for (const { _id: trackId, owner, trackName, artistName } of next) {
    const search = isSearchKey(trackId);
    const cost = search ? REQUESTS_PER_SEARCH : REQUESTS_PER_TRACK;
    const { left, blockedMs, perRun } = deps.budget(runStartedAt);
    if (blockedMs > 0) {
      result.stoppedBy = "rate limit";
      break;
    }
    const leftThisRun =
      perRun === undefined ? left : Math.min(left, perRun - spent());
    if (leftThisRun < REQUESTS_PER_TRACK) {
      result.stoppedBy = "budget";
      break;
    }
    // A search does not fit, but a cheaper track lookup further down may.
    if (leftThisRun < cost) {
      skipped = true;
      continue;
    }
    if (tried > 0) await sleep(LOOKUP_PACE_MS);
    tried += 1;
    const spentBefore = spent();
    estimated += cost;
    try {
      const track = search
        ? await deps.search(owner.toString(), trackName, artistName)
        : await deps.lookup(owner.toString(), trackId);
      if (!track) {
        await PendingPlayModel.deleteMany({ trackId });
        noteLookup();
        result.gone += 1;
        failuresInARow = 0;
        continue;
      }
      await deps.storeTrack(owner.toString(), track);
      const requests = spent() - spentBefore;
      result.added += await resolveTrack(trackId, track);
      noteLookup(requests);
      result.looked += 1;
      failuresInARow = 0;
    } catch (e) {
      if (e instanceof HttpError && e.status === 429) {
        result.stoppedBy = "rate limit";
        break;
      }
      logger.warn(
        `[import] Track info for ${trackId} failed, trying again later`,
        e,
      );
      failuresInARow += 1;
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        result.stoppedBy = "errors";
        break;
      }
    }
  }

  if (result.stoppedBy === "done" && skipped) result.stoppedBy = "budget";
  result.waiting = await PendingPlayModel.countDocuments();
  logger.info(
    `[import] Track info: ${result.looked} tracks from Spotify, ${result.added} plays added, ${result.gone} tracks gone, ${result.waiting} plays still waiting (stopped: ${result.stoppedBy})`,
  );
  return result;
}

/** All pending plays and their distinct tracks, for Health. */
export async function pendingTotals() {
  const [plays, tracks] = await Promise.all([
    PendingPlayModel.countDocuments(),
    // Counted in the database: distinct() returns every id in one document.
    PendingPlayModel.aggregate<{ n: number }>([
      { $group: { _id: "$trackId" } },
      { $count: "n" },
    ])
      .allowDiskUse(true)
      .then(([row]) => row?.n ?? 0),
  ]);
  return { plays, tracks };
}

/** Pending plays of one user, for the import screen. */
export function pendingPlayCount(owner: Types.ObjectId | string) {
  return PendingPlayModel.countDocuments({ owner: new Types.ObjectId(owner) });
}
