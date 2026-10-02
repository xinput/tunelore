import type { Types } from "mongoose";
import cron from "node-cron";

import { Lock } from "../tools/lock";
import { logger } from "../tools/logger";
import { getTuneloreEnv } from "./env";
import { runEventSync, syncUserEvents } from "./events/sync";
import { getGlobal, tuneloreModels } from "./models";
import { initVapid } from "./notifications";
import { runReleaseSync } from "./releases";

const DEFAULT_RELEASE_CRON = "0 8 * * *";
const EVENT_CRON = "0 * * * *";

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

const releaseJob = withLock(releaseLock, () => runReleaseSync());
const eventJob = withLock(eventLock, () => runEventSync());

/**
 * Release sync, then event sync; a sync that is already running is skipped.
 * With a user id (manual "Sync now"), that user's concerts are synced even if
 * their sync interval has not passed yet.
 */
export async function triggerSync(userId?: Types.ObjectId): Promise<void> {
  await releaseJob();
  if (userId) {
    await withLock(eventLock, () => syncUserEvents(userId))();
  } else {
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

  let releaseCron = getTuneloreEnv().RELEASE_CRON;
  if (!cron.validate(releaseCron)) {
    logger.error(
      `Tunelore: invalid RELEASE_CRON "${releaseCron}", using "${DEFAULT_RELEASE_CRON}"`,
    );
    releaseCron = DEFAULT_RELEASE_CRON;
  }
  cron.schedule(releaseCron, releaseJob);
  cron.schedule(EVENT_CRON, eventJob);

  // Fresh install: do not wait for the next RELEASE_CRON tick.
  if ((await getGlobal()).releasesCheckedAt === null) {
    void triggerSync();
  }
}
