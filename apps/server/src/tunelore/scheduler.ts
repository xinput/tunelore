import type { Types } from "mongoose";
import cron from "node-cron";

import { Lock } from "../tools/lock";
import { logger } from "../tools/logger";
import { runEventSync, syncUserEvents } from "./events/sync";
import { getGlobal, tuneloreModels } from "./models";
import { initVapid } from "./notifications";
import { runReleaseSync } from "./releases";

// Both syncs tick hourly; each user's interval decides who is due.
const RELEASE_TICK = "0 * * * *";
const EVENT_TICK = "30 * * * *";

const releaseLock = new Lock("Tunelore_ReleaseSync");
const eventLock = new Lock("Tunelore_EventSync");

/** Skips (instead of queueing) a run while the previous one is in flight. */
export function withLock(
  lock: Lock,
  job: () => Promise<void>,
): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) {
      logger.debug("Tunelore: previous sync still running, skipping");
      return;
    }
    running = true;
    await lock.lock();
    try {
      await job();
    } catch (e) {
      logger.error("Tunelore: scheduled job failed", e);
    } finally {
      lock.unlock();
      running = false;
    }
  };
}

const releaseJob = withLock(releaseLock, () =>
  runReleaseSync({}, { onlyDue: true }),
);
const eventJob = withLock(eventLock, () => runEventSync());

/**
 * Release sync, then event sync; a sync that is already running is skipped.
 * With a user id (manual "Sync now"), that user's concerts are synced even if
 * their sync interval has not passed yet.
 */
export async function triggerSync(userId?: Types.ObjectId): Promise<void> {
  if (userId) {
    await withLock(releaseLock, () =>
      runReleaseSync({}, { userIds: [userId] }),
    )();
    await withLock(eventLock, () => syncUserEvents(userId))();
  } else {
    await releaseJob();
    await eventJob();
  }
}

export async function startTunelore(): Promise<void> {
  try {
    // The tl_global singleton unique index must exist before getGlobal runs.
    await Promise.all(tuneloreModels.map((m) => m.syncIndexes()));
    await initVapid();
  } catch (e) {
    // Keep scheduling: syncs may recover, and /push/key inits VAPID lazily.
    logger.error("Tunelore: init failed", e);
  }

  if (process.env.RELEASE_CRON) {
    logger.warn(
      "Tunelore: RELEASE_CRON is no longer used; set the release interval in Settings → Radar",
    );
  }
  cron.schedule(RELEASE_TICK, releaseJob);
  cron.schedule(EVENT_TICK, eventJob);

  // Fresh install: do not wait for the next RELEASE_CRON tick.
  if ((await getGlobal()).releasesCheckedAt === null) {
    void triggerSync();
  }
}
