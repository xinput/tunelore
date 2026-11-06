import { UserModel } from "../database/Models";
import { spotifyHttpClientFactory } from "../tools/apis/queuedHttpClient.providers";
import type { BlockCause } from "../tools/apis/queueHttpClient";
import { logger } from "../tools/logger";
import {
  GlobalModel,
  HealthModel,
  getGlobal,
  type HealthEntry,
} from "./models";
import {
  clientUrl,
  sendNtfy,
  sendPush,
  type PushPayload,
} from "./notifications";
import { IMPORT_BUDGET } from "./pendingPlays";
import { getSettings } from "./settings";

/** A job alerts after this many failed runs in a row. */
export const JOB_ALERT_AFTER = 2;
/** A user's play polling alerts after this many failed polls in a row. */
export const USER_ALERT_AFTER = 3;

const HOUR_MS = 3_600_000;
const MAX_ERROR_LENGTH = 500;

export type HealthAlert = (payload: PushPayload) => Promise<void>;

/**
 * Outcome of a run that Spotify's rate limit stopped. Not a failure: no
 * streak, no alert; Health shows the entry as paused while the block lasts.
 */
export const PAUSED = Symbol("paused");

/** Jobs that call Spotify, so a Spotify block pauses them. */
export const SPOTIFY_JOBS = new Set(["releases", "weekly", "pending-plays"]);

/** Request sources (requestBudget names) as shown in Health. */
const SOURCE_LABELS: Record<string, string> = {
  poll: "Play polling",
  releases: "Release sync",
  weekly: "Weekly playlist build",
  import: "Imported plays lookup and history import",
  other: "Other (logins, pages, Sync now)",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

export interface RecordOptions {
  kind: HealthEntry["kind"];
  label: string;
  alert?: HealthAlert;
  now?: Date;
}

function errorText(error: unknown): string {
  const text =
    error instanceof Error ? error.message : String(error ?? "unknown error");
  return text.slice(0, MAX_ERROR_LENGTH);
}

/**
 * Records one run of a job (or one poll of a user). A failure streak alerts
 * the admins once, when it reaches its threshold; the first success after an
 * alert sends a "recovered" note. Never throws: health tracking must not
 * break the job it watches.
 */
export async function recordHealth(
  key: string,
  error: unknown,
  { kind, label, alert = alertAdmins, now = new Date() }: RecordOptions,
): Promise<void> {
  try {
    if (error === PAUSED) {
      await HealthModel.updateOne(
        { key },
        { $set: { kind, label, lastRunAt: now, lastPausedAt: now } },
        { upsert: true },
      );
      return;
    }
    if (error === undefined) {
      const before = await HealthModel.findOneAndUpdate(
        { key },
        {
          $set: {
            kind,
            label,
            lastRunAt: now,
            lastSuccessAt: now,
            failuresInARow: 0,
            alerted: false,
          },
        },
        { upsert: true, returnDocument: "before" },
      ).lean();
      if (before?.alerted) {
        await alert({
          title: `Tunelore: ${label} works again`,
          body: `Recovered after ${before.failuresInARow} failures in a row.`,
          url: clientUrl("/settings/admin"),
          tag: `health-${key}`,
        });
      }
      return;
    }
    const message = errorText(error);
    const after = await HealthModel.findOneAndUpdate(
      { key },
      {
        $set: {
          kind,
          label,
          lastRunAt: now,
          lastError: message,
          lastErrorAt: now,
        },
        $inc: { failuresInARow: 1 },
      },
      { upsert: true, returnDocument: "after" },
    ).lean();
    const threshold = kind === "job" ? JOB_ALERT_AFTER : USER_ALERT_AFTER;
    if (!after || after.failuresInARow < threshold || after.alerted) return;
    // Claim the alert so two concurrent failures send it once.
    const claimed = await HealthModel.updateOne(
      { key, alerted: false },
      { $set: { alerted: true } },
    );
    if (claimed.modifiedCount === 0) return;
    await alert({
      title: `Tunelore: ${label} is failing`,
      body: `${after.failuresInARow} failures in a row. Last error: ${message}`,
      url: clientUrl("/settings/admin"),
      tag: `health-${key}`,
    });
  } catch (e) {
    logger.error(`Tunelore: could not record health for ${key}`, e);
  }
}

/** Sends a health alert to every admin over web push and ntfy. */
export async function alertAdmins(payload: PushPayload): Promise<void> {
  const admins = await UserModel.find({ admin: true }, { _id: 1 }).lean();
  for (const { _id } of admins) {
    const results = await Promise.allSettled([
      sendPush(_id, payload),
      getSettings(_id).then((s) => sendNtfy(s, payload, "health")),
    ]);
    for (const r of results) {
      if (r.status === "rejected") {
        logger.error(`Tunelore: health alert failed for ${_id}`, r.reason);
      }
    }
  }
}

/** Saves a new Spotify block so a restart keeps it (and its cause). */
export function persistSpotifyBlock(cause: BlockCause, until: number): void {
  void (async () => {
    await getGlobal();
    await GlobalModel.updateOne(
      { singleton: "global" },
      {
        $set: {
          spotifyBlockedUntil: new Date(until),
          spotifyBlockCause: { ...cause, at: new Date(cause.at) },
        },
      },
    );
  })().catch((e) => logger.error("Tunelore: could not save Spotify block", e));
}

/** Restores a Spotify block saved before a restart; wires saving new ones. */
export async function restoreSpotifyBlock(): Promise<void> {
  spotifyHttpClientFactory.onBlock(persistSpotifyBlock);
  const global = await getGlobal();
  const until = global.spotifyBlockedUntil?.getTime() ?? 0;
  const cause = global.spotifyBlockCause;
  spotifyHttpClientFactory.restoreBlock(
    until,
    cause ? { ...cause, at: new Date(cause.at).getTime() } : null,
  );
  if (until > Date.now()) {
    logger.warn(
      `[spotify] still blocked by a rate limit until ${new Date(until).toISOString()} (saved before the restart)`,
    );
  }
}

export interface RequestCount {
  source: string;
  label: string;
  lastHour: number;
  lastDay: number;
}

export interface HealthReport {
  spotify: {
    blockedUntil: string | null;
    /** The 429 that started the current or last block. */
    blockCause: {
      at: string;
      path: string;
      source: string;
      sourceLabel: string;
      retryAfterMs: number;
    } | null;
    sentLastHour: number;
    sentLastDay: number;
    importLastHour: number;
    /** Requests since the last restart, by the job that sent them. */
    bySource: RequestCount[];
    /** Most requested endpoints in the last 24 hours (ids replaced). */
    topPaths: { path: string; count: number }[];
  };
  jobs: HealthEntryDto[];
  users: HealthEntryDto[];
}

export type HealthEntryDto = Omit<HealthEntry, "kind"> & {
  /** Stopped by the current Spotify block. */
  paused: boolean;
};

export async function healthReport(now = Date.now()): Promise<HealthReport> {
  const blockedMs = spotifyHttpClientFactory.blockedForMs();
  const entries = await HealthModel.find({}, { _id: 0, __v: 0 })
    .sort({ label: 1 })
    .lean();
  const usesSpotify = (e: HealthEntry) =>
    e.kind === "user" || SPOTIFY_JOBS.has(e.key.replace(/^job:/, ""));
  const dto = (e: HealthEntry): HealthEntryDto => ({
    key: e.key,
    label: e.label,
    lastRunAt: e.lastRunAt,
    lastSuccessAt: e.lastSuccessAt,
    lastError: e.lastError,
    lastErrorAt: e.lastErrorAt,
    failuresInARow: e.failuresInARow,
    alerted: e.alerted,
    lastPausedAt: e.lastPausedAt ?? null,
    paused: blockedMs > 0 && usesSpotify(e),
  });
  const day = spotifyHttpClientFactory.sentBy(
    24 * HOUR_MS,
    (r) => r.budget ?? "other",
  );
  const hour = spotifyHttpClientFactory.sentBy(
    HOUR_MS,
    (r) => r.budget ?? "other",
  );
  const bySource = Object.keys(day)
    .map((source) => ({
      source,
      label: sourceLabel(source),
      lastHour: hour[source] ?? 0,
      lastDay: day[source] ?? 0,
    }))
    .sort((a, b) => b.lastDay - a.lastDay);
  const topPaths = Object.entries(
    spotifyHttpClientFactory.sentBy(24 * HOUR_MS, (r) => r.path),
  )
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const cause = spotifyHttpClientFactory.blockCause();
  return {
    spotify: {
      blockedUntil:
        blockedMs > 0 ? new Date(now + blockedMs).toISOString() : null,
      blockCause: cause
        ? {
            at: new Date(cause.at).toISOString(),
            path: cause.path,
            source: cause.source,
            sourceLabel: sourceLabel(cause.source),
            retryAfterMs: cause.retryAfterMs,
          }
        : null,
      bySource,
      topPaths,
      sentLastHour: spotifyHttpClientFactory.sentWithin(HOUR_MS),
      sentLastDay: spotifyHttpClientFactory.sentWithin(24 * HOUR_MS),
      importLastHour: spotifyHttpClientFactory.sentWithin(
        HOUR_MS,
        IMPORT_BUDGET,
      ),
    },
    jobs: entries.filter((e) => e.kind === "job").map(dto),
    users: entries.filter((e) => e.kind === "user").map(dto),
  };
}
