import { INTERVAL_HOURS } from "@tunelore/shared";
import type { Types } from "mongoose";
import { z } from "zod";

import { getTuneloreEnv } from "./env";
import { SettingsModel, type AlertKind, type TlSettings } from "./models";
import { offsetAt } from "./wrapped/period";

const intervalHoursSchema = z.union(INTERVAL_HOURS.map((h) => z.literal(h)));

export const settingsPatchSchema = z.strictObject({
  ntfy: z
    .strictObject({
      url: z
        .url()
        .refine((v) => /^https?:\/\//.test(v), "ntfy url must be http or https")
        .nullable()
        .optional(),
      topic: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,64}$/)
        .nullable()
        .optional(),
    })
    .optional(),
  notify: z
    .strictObject({
      releases: z.boolean().optional(),
      events: z.boolean().optional(),
    })
    .optional(),
  events: z
    .strictObject({
      lat: z.number().min(-90).max(90).nullable().optional(),
      lon: z.number().min(-180).max(180).nullable().optional(),
      radiusKm: z.number().min(1).max(500).optional(),
      intervalHours: intervalHoursSchema.optional(),
      fallbackProviders: z.boolean().optional(),
    })
    .optional(),
  releases: z
    .strictObject({ intervalHours: intervalHoursSchema.optional() })
    .optional(),
  scope: z
    .strictObject({
      playThreshold: z.number().int().min(1).max(10000).optional(),
      windowDays: z.number().int().min(1).max(3650).optional(),
    })
    .optional(),
  weekly: z
    .strictObject({
      enabled: z.boolean().optional(),
      total: z.number().int().min(20).max(100).optional(),
      releasesCap: z.number().int().min(0).max(100).optional(),
      topCap: z.number().int().min(0).max(100).optional(),
      day: z.number().int().min(0).max(6).optional(),
      hour: z.number().int().min(0).max(23).optional(),
    })
    .optional(),
  concerts: z
    .strictObject({
      setlistfmUsername: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_.-]{1,64}$/)
        .nullable()
        .optional(),
      setlistfmAuto: z.boolean().optional(),
    })
    .optional(),
});

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

type UserId = Types.ObjectId | string;

function defaults(userId: UserId): Record<string, unknown> {
  return {
    userId,
    ntfy: { url: null, topic: null },
    notify: { releases: true, events: true },
    events: {
      lat: null,
      lon: null,
      radiusKm: getTuneloreEnv().EVENTS_DEFAULT_RADIUS_KM,
      intervalHours: 24,
      fallbackProviders: false,
      lastSyncAt: null,
    },
    scope: { playThreshold: 20, windowDays: 180 },
    releases: releasesDefaults(),
    baselineAt: { releases: null, events: null },
    weekly: weeklyDefaults(),
    concerts: concertsDefaults(),
  };
}

function concertsDefaults(): TlSettings["concerts"] {
  return {
    setlistfmUsername: null,
    setlistfmAuto: false,
    setlistfmLastImportAt: null,
  };
}

function weeklyDefaults(): TlSettings["weekly"] {
  return {
    enabled: false,
    total: 50,
    releasesCap: 20,
    topCap: 20,
    day: 5,
    hour: 6,
    playlistId: null,
    lastBuiltAt: null,
    lastAttemptAt: null,
    lastRecommended: [],
    coverVersion: null,
  };
}

function releasesDefaults(): TlSettings["releases"] {
  return { intervalHours: 24, lastSyncAt: null, lastAttemptAt: null };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    v !== null &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    !(v instanceof Date) &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

/**
 * Dotted paths (with their default) that `actual` lacks, at any depth:
 * whole sections added by later versions and single fields added to an
 * existing section.
 */
export function missingSettingsPaths(
  defaultsValue: Record<string, unknown>,
  actual: Record<string, unknown>,
  prefix = "",
  out: Record<string, unknown> = {},
): Record<string, unknown> {
  for (const [key, value] of Object.entries(defaultsValue)) {
    if (!prefix && key === "userId") continue;
    const current = actual[key];
    if (current === undefined) {
      out[`${prefix}${key}`] = value;
    } else if (isPlainObject(value) && isPlainObject(current)) {
      missingSettingsPaths(value, current, `${prefix}${key}.`, out);
    }
  }
  return out;
}

function setPath(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
) {
  const keys = path.split(".");
  let node = target;
  for (const key of keys.slice(0, -1)) {
    if (!isPlainObject(node[key])) node[key] = {};
    node = node[key] as Record<string, unknown>;
  }
  node[keys[keys.length - 1]!] = value;
}

/**
 * Stores every missing section and field of every settings document, so a
 * later dotted $set (for example "weekly.enabled") never creates a section
 * with only that field. Runs at startup; returns how many documents changed.
 */
export async function fillMissingSettings(): Promise<number> {
  let changed = 0;
  const docs = await SettingsModel.find({}).lean();
  for (const doc of docs) {
    const missing = missingSettingsPaths(
      defaults(doc.userId),
      doc as unknown as Record<string, unknown>,
    );
    if (Object.keys(missing).length === 0) continue;
    await SettingsModel.updateOne({ _id: doc._id }, { $set: missing });
    changed += 1;
  }
  return changed;
}

export async function getSettings(userId: UserId): Promise<TlSettings> {
  const existing = await SettingsModel.findOne({ userId }).lean();
  if (existing) {
    // Startup fills old documents (fillMissingSettings); this catches a
    // document written by an older replica or restored from a backup since.
    const missing = missingSettingsPaths(
      defaults(userId),
      existing as unknown as Record<string, unknown>,
    );
    if (Object.keys(missing).length === 0) return existing;
    await SettingsModel.updateOne({ userId }, { $set: missing });
    const filled = existing as unknown as Record<string, unknown>;
    for (const [path, value] of Object.entries(missing)) {
      setPath(filled, path, value);
    }
    return existing;
  }
  try {
    return (await SettingsModel.create(defaults(userId))).toObject();
  } catch (e) {
    const raced = await SettingsModel.findOne({ userId }).lean();
    if (raced) {
      return raced;
    }
    throw e;
  }
}

function flatten(
  value: object,
  prefix: string,
  out: Record<string, unknown> = {},
): Record<string, unknown> {
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined) {
      continue;
    }
    if (
      v !== null &&
      typeof v === "object" &&
      !(v instanceof Date) &&
      !Array.isArray(v)
    ) {
      flatten(v, `${prefix}${key}.`, out);
    } else {
      out[`${prefix}${key}`] = v;
    }
  }
  return out;
}

async function setFields(
  userId: UserId,
  fields: Record<string, unknown>,
): Promise<void> {
  await getSettings(userId);
  if (Object.keys(fields).length > 0) {
    await SettingsModel.updateOne({ userId }, { $set: fields });
  }
}

export async function updateSettings(
  userId: UserId,
  patch: SettingsPatch,
): Promise<TlSettings> {
  await setFields(userId, flatten(patch, ""));
  return getSettings(userId);
}

export async function setBaseline(
  userId: UserId,
  kind: AlertKind,
  at: Date,
): Promise<void> {
  await setFields(userId, {
    [kind === "release" ? "baselineAt.releases" : "baselineAt.events"]: at,
  });
}

export async function setEventsSyncedAt(
  userId: UserId,
  at: Date,
): Promise<void> {
  await setFields(userId, { "events.lastSyncAt": at });
}

export async function setReleasesSyncedAt(
  userId: UserId,
  at: Date,
): Promise<void> {
  await setFields(userId, {
    "releases.lastSyncAt": at,
    "releases.lastAttemptAt": null,
  });
}

/** A release sync that missed some artists; the lookback stays. */
export async function setReleasesAttemptedAt(
  userId: UserId,
  at: Date,
): Promise<void> {
  await setFields(userId, { "releases.lastAttemptAt": at });
}

export async function setWeeklyState(
  userId: UserId,
  fields: {
    playlistId?: string;
    lastBuiltAt?: Date;
    lastAttemptAt?: Date;
    lastRecommended?: TlSettings["weekly"]["lastRecommended"];
    coverVersion?: number | null;
  },
): Promise<void> {
  await setFields(userId, flatten(fields, "weekly."));
}

export function weeklyCapsError(w: {
  total: number;
  releasesCap: number;
  topCap: number;
}): string | null {
  return w.releasesCap + w.topCap > w.total ? "WEEKLY_CAPS_EXCEED_TOTAL" : null;
}

/** The process timezone (TZ env), used when no user timezone is given. */
function localTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Wall-clock time of `now` in `timeZone`, as a Date read with getUTC*. */
function wallClock(now: Date, timeZone: string): Date {
  return new Date(now.getTime() + offsetAt(now, timeZone));
}

/** The instant whose wall-clock time in `timeZone` is `wall` (UTC fields). */
function fromWallClock(wall: Date, timeZone: string): Date {
  const guess = wall.getTime() - offsetAt(wall, timeZone);
  // The offset at the result can differ from the one at the guess (DST).
  return new Date(wall.getTime() - offsetAt(new Date(guess), timeZone));
}

/**
 * The most recent weekly slot at or before `now`, in the user's timezone
 * (default: server local time).
 */
export function weeklySlotAt(
  day: number,
  hour: number,
  now: Date,
  timeZone = localTimezone(),
): Date {
  const wall = wallClock(now, timeZone);
  const back = (wall.getUTCDay() - day + 7) % 7;
  wall.setUTCHours(hour, 0, 0, 0);
  wall.setUTCDate(wall.getUTCDate() - back);
  let slot = fromWallClock(wall, timeZone);
  if (slot > now) {
    wall.setUTCDate(wall.getUTCDate() - 7);
    slot = fromWallClock(wall, timeZone);
  }
  return slot;
}

/** A failed weekly build is retried at most this often. */
const WEEKLY_RETRY_MS = 6 * 3_600_000;

export function isWeeklyDue(
  w: Pick<
    TlSettings["weekly"],
    "enabled" | "day" | "hour" | "lastBuiltAt" | "lastAttemptAt"
  >,
  now: Date,
  timeZone?: string,
): boolean {
  if (!w.enabled) {
    return false;
  }
  const slot = weeklySlotAt(w.day, w.hour, now, timeZone);
  if (w.lastBuiltAt !== null && new Date(w.lastBuiltAt) >= slot) {
    return false;
  }
  const attempt = w.lastAttemptAt === null ? null : new Date(w.lastAttemptAt);
  return (
    attempt === null ||
    attempt < slot ||
    now.getTime() - attempt.getTime() >= WEEKLY_RETRY_MS
  );
}

const HOUR_MS = 3_600_000;

/** Release and concert checks run on fixed local hours (user timezone) counted from this anchor. */
export const SLOT_ANCHOR_HOUR = 6;

/**
 * The latest check slot at or before `now`. Slots repeat every
 * min(interval, 24) hours from 06:00 local time: 6h = 00/06/12/18,
 * 12h = 06/18, 24h and longer = 06:00.
 */
export function latestSlot(
  intervalHours: number,
  now: Date,
  timeZone = localTimezone(),
): Date {
  const period = Math.min(intervalHours, 24);
  const wall = wallClock(now, timeZone);
  const hour = wall.getUTCHours();
  const sinceAnchor = (((hour - SLOT_ANCHOR_HOUR) % 24) + 24) % 24;
  wall.setUTCHours(hour - (sinceAnchor % period), 0, 0, 0);
  return fromWallClock(wall, timeZone);
}

/**
 * True when a release or concert check is due: never synced, or not synced since the
 * latest slot and at least half a period short of the interval has passed.
 * The margin keeps a "Sync now" just before a slot from syncing twice and
 * makes multi-day intervals land on 06:00 of the right day. A failed run
 * leaves lastSyncAt alone, so the next hourly tick retries.
 */
export function isSlotDue(
  {
    intervalHours,
    lastSyncAt,
  }: { intervalHours: number; lastSyncAt: Date | null },
  now: Date,
  timeZone?: string,
): boolean {
  if (lastSyncAt === null) return true;
  const last = new Date(lastSyncAt).getTime();
  const period = Math.min(intervalHours, 24);
  return (
    last < latestSlot(intervalHours, now, timeZone).getTime() &&
    now.getTime() - last >= (intervalHours - period / 2) * HOUR_MS
  );
}
