import type { Types } from "mongoose";

import { InfosModel } from "../database/Models";

/** Play count per primary artist within the last `windowDays` days (inclusive). */
export async function getPlayCounts(
  userId: Types.ObjectId,
  windowDays: number,
  now = new Date(),
): Promise<Map<string, number>> {
  const since = new Date(now.getTime() - windowDays * 86_400_000);
  const rows = await InfosModel.aggregate<{ _id: string; count: number }>([
    { $match: { owner: userId, played_at: { $gte: since } } },
    { $group: { _id: "$primaryArtistId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.count]));
}
