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
  };
}

export async function getSettings(userId: UserId): Promise<TlSettings> {
  const existing = await SettingsModel.findOne({ userId }).lean();
  if (existing) {
    // Settings saved by older versions miss newer sections; lean() applies no defaults.
    return {
      ...existing,
      releases: existing.releases ?? { intervalHours: 24, lastSyncAt: null },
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
    if (v !== null && typeof v === "object" && !(v instanceof Date)) {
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
