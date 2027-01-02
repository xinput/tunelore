import { InfosModel } from "../../database/Models";
import type { User } from "../../database/schemas/user";
import { WrappedCacheModel, type WrappedCache } from "../models";
import { buildWrapped } from "./build";
import { wrappedConcerts } from "./concerts";
import { userTimezone, yearRange } from "./period";
import {
  WRAPPED_DATA_VERSION,
  type WrappedData,
  type WrappedYear,
} from "./types";

/** The current year is recomputed at most this often. */
const CURRENT_YEAR_TTL_MS = 6 * 3600_000;

/** A user's Wrapped year with its concerts, which are never cached. */
export async function getWrapped(
  user: User,
  year: number,
  now = new Date(),
): Promise<WrappedData> {
  const [data, concerts] = await Promise.all([
    getWrappedYear(user, year, now),
    wrappedConcerts(user, year, now),
  ]);
  return { ...data, concerts };
}

/**
 * The play-based part of a Wrapped year, from `tl_wrapped` when still valid. A past year
 * stays valid while the plays in it and before it are unchanged (an import
 * into an old year makes it stale, and changes first listens of later years); the current year for 6 hours. A timezone change makes
 * either stale: the year's bounds and every local time move. A year without
 * plays throws NoPlaysError and is not stored.
 */
export async function getWrappedYear(
  user: User,
  year: number,
  now = new Date(),
): Promise<WrappedYear> {
  const timezone = userTimezone(user);
  const { start, end, partial } = yearRange(year, timezone, now);
  const cached = await WrappedCacheModel.findOne({
    userId: user._id,
    year,
  }).lean<WrappedCache>();
  // An entry from while the year was running is stale once it has ended.
  const usable =
    cached &&
    cached.version === WRAPPED_DATA_VERSION &&
    cached.timezone === timezone &&
    cached.data.partial === partial;
  if (
    usable &&
    partial &&
    now.getTime() - cached.computedAt.getTime() < CURRENT_YEAR_TTL_MS
  ) {
    return cached.data;
  }
  // Same filter as basicMatch in the Wrapped queries.
  const plays = (played_at: { $gt?: Date; $lt: Date }) =>
    InfosModel.countDocuments({
      owner: user._id,
      blacklistedBy: { $exists: false },
      played_at,
    });
  const [playCount, playCountUntil] = await Promise.all([
    plays({ $gt: start, $lt: end }),
    plays({ $lt: end }),
  ]);
  if (
    usable &&
    !partial &&
    cached.playCount === playCount &&
    cached.playCountUntil === playCountUntil
  ) {
    return cached.data;
  }
  const data = await buildWrapped(user, year, now);
  await WrappedCacheModel.updateOne(
    { userId: user._id, year },
    {
      $set: {
        version: WRAPPED_DATA_VERSION,
        playCount,
        playCountUntil,
        data,
        computedAt: now,
        timezone,
      },
    },
    { upsert: true },
  );
  return data;
}
