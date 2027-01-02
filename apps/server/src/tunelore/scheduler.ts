import type { Types } from "mongoose";
import cron from "node-cron";

import { spotifyHttpClientFactory } from "../tools/apis/queuedHttpClient.providers";
import { requestBudget } from "../tools/apis/queueHttpClient";
import { Lock } from "../tools/lock";
import { logger } from "../tools/logger";
import { backfillAvatars } from "./avatars";
import { runScheduledSetlistfmImports } from "./concerts/importSetlistfm";
import { runPosterJob } from "./concerts/posters/search";
import { dedupeStoredLineups, runSetlistSync } from "./concerts/setlists";
import { deleteDroppedEntries } from "./concerts/store";
import { runEventSync, syncUserEvents } from "./events/sync";
import {
  PAUSED,
  SPOTIFY_JOBS,
  recordHealth,
  restoreSpotifyBlock,
} from "./health";
import { getGlobal, tuneloreModels } from "./models";
import { initVapid } from "./notifications";
import {
  enrichPendingPlays,
  PENDING_PLAYS_EVERY_MINUTES,
  restoreImportRequests,
} from "./pendingPlays";
import { backfillPlayedMs } from "./playedTime";
import { runReleaseSync } from "./releases";
import { fillMissingSettings } from "./settings";
import { defaultWeeklyDeps, runWeeklyBuild } from "./weekly/run";
import { ensureWrappedIndexes } from "./wrapped/indexes";

// Both syncs tick hourly; each user's interval decides who is due.
const RELEASE_TICK = "0 * * * *";
const EVENT_TICK = "30 * * * *";
// Weekly playlists: each user's day and hour decide who is due.
const WEEKLY_TICK = "15 * * * *";
// Concerts: setlists, then posters, then scheduled setlist.fm imports.
const SETLIST_TICK = "0 4 * * *";
const POSTER_TICK = "30 4 * * *";
const SETLISTFM_IMPORT_TICK = "45 4 * * *";
// Imported plays waiting for track info; each run stays in the hourly budget.
const PENDING_PLAYS_TICK = `*/${PENDING_PLAYS_EVERY_MINUTES} * * * *`;

const releaseLock = new Lock("Tunelore_ReleaseSync");
const eventLock = new Lock("Tunelore_EventSync");
const weeklyLock = new Lock("Tunelore_WeeklyBuild");
const setlistLock = new Lock("Tunelore_SetlistSync");
const posterLock = new Lock("Tunelore_PosterSearch");
const setlistfmImportLock = new Lock("Tunelore_SetlistfmImport");
const pendingPlaysLock = new Lock("Tunelore_PendingPlays");

/** Health entry of a scheduled job (Settings → Admin → Health). */
export interface JobHealth {
  key: string;
  label: string;
}

/**
 * Skips (instead of queueing) a run while the previous run of the same
 * wrapper is in flight. A wrapper made per call only waits for the lock.
 * With `health`, each run's outcome is recorded and a failure streak alerts
 * the admins.
 */
export function withLock(
  lock: Lock,
  job: () => Promise<void>,
  health?: JobHealth,
): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) {
      logger.debug("Tunelore: previous sync still running, skipping");
      return;
    }
    running = true;
    let failure: unknown;
    let locked = false;
    try {
      await lock.lock();
      locked = true;
      // Spotify requests of this run count under the job's name (Health).
      await (health ? requestBudget.run(health.key, job) : job());
    } catch (e) {
      failure = e ?? new Error("unknown error");
      logger.error("Tunelore: scheduled job failed", e);
    } finally {
      if (locked) lock.unlock();
      running = false;
    }
    if (health) {
      // A Spotify job that ends during a block was stopped by it, not done.
      const paused =
        failure === undefined &&
        SPOTIFY_JOBS.has(health.key) &&
        spotifyHttpClientFactory.blockedForMs() > 0;
      await recordHealth(`job:${health.key}`, paused ? PAUSED : failure, {
        kind: "job",
        label: health.label,
      });
    }
  };
}

const releaseJob = withLock(
  releaseLock,
  () => runReleaseSync({}, { onlyDue: true }),
  { key: "releases", label: "Release sync" },
);
const eventJob = withLock(eventLock, () => runEventSync(), {
  key: "events",
  label: "Concert sync",
});
const setlistJob = withLock(
  setlistLock,
  async () => {
    await runSetlistSync();
  },
  { key: "setlists", label: "Setlist sync" },
);
const posterJob = withLock(
  posterLock,
  async () => {
    await runPosterJob();
  },
  { key: "posters", label: "Poster search" },
);

/** Poster search after an import; skipped while the nightly run (or another import's) is busy. */
export function triggerPosterJob(): Promise<void> {
  return posterJob();
}
const setlistfmImportJob = withLock(
  setlistfmImportLock,
  () => runScheduledSetlistfmImports(),
  { key: "setlistfm-import", label: "setlist.fm import" },
);

const pendingPlaysJob = withLock(
  pendingPlaysLock,
  async () => {
    await enrichPendingPlays();
  },
  { key: "pending-plays", label: "History import" },
);

/** Track info for imported plays right after an import; skipped while a run is busy. */
export function triggerPendingPlays(): Promise<void> {
  return pendingPlaysJob();
}

/** The weekly build's release sync shares the release lock with the hourly sync. */
function weeklyDeps() {
  return {
    ...defaultWeeklyDeps(),
    syncReleases: (userId: Types.ObjectId) =>
      withLock(releaseLock, () => runReleaseSync({}, { userIds: [userId] }))(),
  };
}

let weeklyRunning = false;

/** True while a weekly build runs; a new one would be skipped. */
export function isWeeklyBuildRunning(): boolean {
  return weeklyRunning;
}

/**
 * Weekly playlist build: every due user, or one user on "Rebuild now". A build
 * that starts while another is running is skipped.
 */
export async function triggerWeeklyBuild(
  userId?: Types.ObjectId,
): Promise<void> {
  if (weeklyRunning) {
    logger.debug("Tunelore: weekly build already running, skipping");
    return;
  }
  weeklyRunning = true;
  try {
    await withLock(
      weeklyLock,
      () =>
        runWeeklyBuild(
          weeklyDeps(),
          userId ? { userIds: [userId] } : { onlyDue: true },
        ),
      userId ? undefined : { key: "weekly", label: "Weekly playlist build" },
    )();
  } finally {
    weeklyRunning = false;
  }
}

/**
 * Release sync, then event sync; a sync that is already running is skipped.
 * With a user id (manual "Sync now"), that user's concerts are synced even if
 * their sync interval has not passed yet.
 */
/** Users with a "Sync now" in flight; a repeated tap is skipped, not queued. */
const manualSyncs = new Set<string>();

/** True while the user's "Sync now" runs; a new one would be skipped. */
export function isSyncRunning(userId: Types.ObjectId): boolean {
  return manualSyncs.has(userId.toString());
}

export async function triggerSync(userId?: Types.ObjectId): Promise<void> {
  if (userId) {
    const key = userId.toString();
    if (manualSyncs.has(key)) {
      logger.debug(`Tunelore: sync for ${key} already running, skipping`);
      return;
    }
    manualSyncs.add(key);
    try {
      await withLock(releaseLock, () =>
        runReleaseSync({}, { userIds: [userId] }),
      )();
      await withLock(eventLock, () => syncUserEvents(userId))();
    } finally {
      manualSyncs.delete(key);
    }
  } else {
    await releaseJob();
    await eventJob();
  }
}

/** Played time of plays stored before it was tracked; holds off the import enrichment. */
async function backfillPlayedTime(): Promise<void> {
  await pendingPlaysLock.lock();
  try {
    const estimated = await backfillPlayedMs();
    if (estimated > 0) {
      logger.info(`Tunelore: estimated played time of ${estimated} plays`);
    }
  } catch (e) {
    logger.error("Tunelore: played time backfill failed", e);
  } finally {
    pendingPlaysLock.unlock();
  }
}

export async function startTunelore(): Promise<void> {
  try {
    // The tl_global singleton unique index must exist before getGlobal runs.
    await Promise.all(tuneloreModels.map((m) => m.syncIndexes()));
  } catch (e) {
    logger.error("Tunelore: index sync failed", e);
  }
  try {
    // First, on its own: after a restart during a long 429, a failed init
    // step must not let the jobs hit Spotify again.
    await restoreSpotifyBlock();
  } catch (e) {
    logger.error("Tunelore: restoring the Spotify block failed", e);
  }
  try {
    // The import's hourly and daily budget, counted before the restart.
    await restoreImportRequests();
  } catch (e) {
    logger.error("Tunelore: restoring the import budget failed", e);
  }
  try {
    const filled = await fillMissingSettings();
    if (filled > 0) {
      logger.info(`Tunelore: filled missing settings in ${filled} documents`);
    }
    await ensureWrappedIndexes();
    const lineups = await dedupeStoredLineups();
    if (lineups > 0) {
      logger.info(`Tunelore: merged duplicate acts in ${lineups} lineups`);
    }
    const dropped = await deleteDroppedEntries();
    if (dropped > 0) {
      logger.info(`Tunelore: deleted ${dropped} dropped concert entries`);
    }
  } catch (e) {
    // Keep scheduling: syncs may recover.
    logger.error("Tunelore: init failed", e);
  }
  try {
    // On its own: without the keys no push goes out until the next restart.
    await initVapid();
  } catch (e) {
    logger.error("Tunelore: push setup failed", e);
  }

  if (process.env.RELEASE_CRON) {
    logger.warn(
      "Tunelore: RELEASE_CRON is no longer used; set the release interval in Settings → Radar",
    );
  }
  cron.schedule(RELEASE_TICK, releaseJob);
  cron.schedule(EVENT_TICK, eventJob);
  cron.schedule(WEEKLY_TICK, () => triggerWeeklyBuild());
  cron.schedule(SETLIST_TICK, setlistJob);
  cron.schedule(POSTER_TICK, posterJob);
  cron.schedule(SETLISTFM_IMPORT_TICK, setlistfmImportJob);
  cron.schedule(PENDING_PLAYS_TICK, pendingPlaysJob);
  // Can take a while on a large history; the crons need not wait for it.
  void backfillPlayedTime();
  backfillAvatars().catch((e) =>
    logger.error("Tunelore: avatar backfill failed", e),
  );

  // Fresh install: do not wait for the next RELEASE_CRON tick.
  if ((await getGlobal()).releasesCheckedAt === null) {
    void triggerSync();
  }
}
