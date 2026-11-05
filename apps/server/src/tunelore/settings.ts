import type { Types } from "mongoose";
import { z } from "zod";

import { getTuneloreEnv } from "./env";
import { SettingsModel, type AlertKind, type TlSettings } from "./models";

const intervalHoursSchema = z.union([
  z.literal(6),
  z.literal(12),
  z.literal(24),
  z.literal(48),
  z.literal(72),
  z.literal(168),
]);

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
    releases: { intervalHours: 24, lastSyncAt: null },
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
    releasesCap: 15,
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
  return { intervalHours: 24, lastSyncAt: null };
}

export async function getSettings(userId: UserId): Promise<TlSettings> {
  const existing = await SettingsModel.findOne({ userId }).lean();
  if (existing) {
    // Settings saved by older versions miss newer sections, and lean() applies
    // no defaults. Store the missing sections so a later dotted $set (for
    // example "weekly.enabled") does not leave a section with only that field.
    const missing: Record<string, unknown> = {};
    if (!existing.releases) missing.releases = releasesDefaults();
    if (!existing.weekly) missing.weekly = weeklyDefaults();
    if (!existing.concerts) missing.concerts = concertsDefaults();
    if (Object.keys(missing).length > 0) {
      await SettingsModel.updateOne({ userId }, { $set: missing });
    }
    return {
      ...existing,
      releases: { ...releasesDefaults(), ...existing.releases },
      weekly: { ...weeklyDefaults(), ...existing.weekly },
      concerts: { ...concertsDefaults(), ...existing.concerts },
    };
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
  await setFields(userId, { "releases.lastSyncAt": at });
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

/** The most recent weekly slot at or before `now`, in server local time. */
export function weeklySlotAt(day: number, hour: number, now: Date): Date {
  const slot = new Date(now);
  slot.setHours(hour, 0, 0, 0);
  slot.setDate(slot.getDate() - ((now.getDay() - day + 7) % 7));
  if (slot > now) {
    slot.setDate(slot.getDate() - 7);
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
): boolean {
  if (!w.enabled) {
    return false;
  }
  const slot = weeklySlotAt(w.day, w.hour, now);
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

/** True when a sync with this interval has never run or its interval has passed. */
export function isIntervalDue(
  {
    intervalHours,
    lastSyncAt,
  }: { intervalHours: number; lastSyncAt: Date | null },
  now: Date,
): boolean {
  return (
    lastSyncAt === null ||
    now.getTime() - new Date(lastSyncAt).getTime() >= intervalHours * HOUR_MS
  );
}

/** Release syncs run on fixed local hours counted from this anchor (TZ env). */
export const RELEASE_SLOT_ANCHOR_HOUR = 6;

/**
 * The latest release slot at or before `now`. Slots repeat every
 * min(interval, 24) hours from 06:00 local time: 6h = 00/06/12/18,
 * 12h = 06/18, 24h and longer = 06:00.
 */
export function latestReleaseSlot(intervalHours: number, now: Date): Date {
  const period = Math.min(intervalHours, 24);
  const hour = now.getHours();
  const sinceAnchor = (((hour - RELEASE_SLOT_ANCHOR_HOUR) % 24) + 24) % 24;
  const slot = new Date(now);
  slot.setHours(hour - (sinceAnchor % period), 0, 0, 0);
  return slot;
}

/**
 * True when a release sync is due: never synced, or not synced since the
 * latest slot and at least half a period short of the interval has passed.
 * The margin keeps a "Sync now" just before a slot from syncing twice and
 * makes multi-day intervals land on 06:00 of the right day. A failed run
 * leaves lastSyncAt alone, so the next hourly tick retries.
 */
export function isReleaseSlotDue(
  {
    intervalHours,
    lastSyncAt,
  }: { intervalHours: number; lastSyncAt: Date | null },
  now: Date,
): boolean {
  if (lastSyncAt === null) return true;
  const last = new Date(lastSyncAt).getTime();
  const period = Math.min(intervalHours, 24);
  return (
    last < latestReleaseSlot(intervalHours, now).getTime() &&
    now.getTime() - last >= (intervalHours - period / 2) * HOUR_MS
  );
}
