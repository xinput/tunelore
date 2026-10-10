import { InfosModel } from "../../database/Models";
import type { User } from "../../database/schemas/user";
import { WrappedCacheModel } from "../models";
import { buildWrapped } from "./build";
import { userTimezone, yearRange } from "./period";
import { WRAPPED_DATA_VERSION, type WrappedData } from "./types";

/** The current year is recomputed at most this often. */
const CURRENT_YEAR_TTL_MS = 6 * 3600_000;

/**
 * A user's Wrapped year, from `tl_wrapped` when still valid. A past year
 * stays valid while its play count is unchanged (an import into an old year
 * makes it stale); the current year for 6 hours. A year without plays
 * throws NoPlaysError and is not stored.
 */
export async function getWrapped(
  user: User,
  year: number,
  now = new Date(),
): Promise<WrappedData> {
  const { start, end, partial } = yearRange(year, userTimezone(user), now);
  // Same filter as basicMatch in the Wrapped queries.
  const playCount = await InfosModel.countDocuments({
    owner: user._id,
    blacklistedBy: { $exists: false },
    played_at: { $gt: start, $lt: end },
  });
  const cached = await WrappedCacheModel.findOne({
    userId: user._id,
    year,
  }).lean();
  if (cached && cached.version === WRAPPED_DATA_VERSION) {
    const fresh = partial
      ? now.getTime() - cached.computedAt.getTime() < CURRENT_YEAR_TTL_MS
      : cached.playCount === playCount;
    if (fresh) {
      return cached.data;
    }
  }
  const data = await buildWrapped(user, year, now);
  await WrappedCacheModel.updateOne(
    { userId: user._id, year },
    {
      $set: { version: WRAPPED_DATA_VERSION, playCount, data, computedAt: now },
    },
    { upsert: true },
  );
  return data;
}
