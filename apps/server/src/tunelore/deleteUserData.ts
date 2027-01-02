import { Types } from "mongoose";

import { ImporterStateModel } from "../database/Models";
import {
  AffinityPlaylistModel,
  AlertModel,
  ConcertEventModel,
  ConcertModel,
  HealthModel,
  HiddenEventModel,
  PendingPlayModel,
  PushPromptModel,
  PushSubscriptionModel,
  SettingsModel,
  UntrackedArtistModel,
  WatchlistModel,
  WrappedCacheModel,
  WrappedPlaylistModel,
} from "./models";

/**
 * Deletes what Tunelore stores for a user. Concert events stay: other users
 * may track them, and can edit the manual ones from now on. Affinity playlists with the user go for everyone in them,
 * since they can no longer be built; the playlists on Spotify stay.
 */
export async function deleteUserData(id: string): Promise<void> {
  const userId = new Types.ObjectId(id);
  await Promise.all([
    SettingsModel.deleteMany({ userId }),
    WatchlistModel.deleteMany({ userId }),
    AlertModel.deleteMany({ userId }),
    PushSubscriptionModel.deleteMany({ userId }),
    PushPromptModel.deleteMany({ userId }),
    HiddenEventModel.deleteMany({ userId }),
    UntrackedArtistModel.deleteMany({ userId }),
    WrappedCacheModel.deleteMany({ userId }),
    WrappedPlaylistModel.deleteMany({ userId }),
    ConcertModel.deleteMany({ userId }),
    ConcertEventModel.updateMany(
      { createdBy: userId },
      { $set: { createdBy: null } },
    ),
    PendingPlayModel.deleteMany({ owner: userId }),
    AffinityPlaylistModel.deleteMany({ userIds: userId }),
    HealthModel.deleteMany({ key: `poll:${id}` }),
    ImporterStateModel.deleteMany({ user: userId }),
  ]);
}
