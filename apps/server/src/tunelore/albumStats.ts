import { InfosModel } from "../database/Models";
import {
  getGroupByDateProjection,
  getGroupingByTimeSplit,
} from "../database/queries/statsTools";
import type { User } from "../database/schemas/user";
import { Timesplit } from "../tools/types";

/**
 * The album's months with the most plays, like bestPeriodOfArtist/-Track.
 * Upstream's album stats never sent one, but the album page shows it.
 */
export const bestPeriodOfAlbum = (user: User, albumId: string) =>
  InfosModel.aggregate([
    { $match: { owner: user._id, albumId } },
    { $project: getGroupByDateProjection(user.settings.timezone) },
    {
      $group: { _id: null, items: { $push: "$$CURRENT" }, total: { $sum: 1 } },
    },
    { $unwind: "$items" },
    {
      $group: {
        _id: getGroupingByTimeSplit(Timesplit.month, "items"),
        count: { $sum: 1 },
        total: { $last: "$total" },
      },
    },
    { $sort: { count: -1 } },
    { $limit: 2 },
  ]);
