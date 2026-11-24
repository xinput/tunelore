import { Types } from "mongoose";

import { AffinityPlaylistModel, type AffinityPlaylist } from "../models";

type Settings = Pick<
  AffinityPlaylist,
  "userIds" | "key" | "name" | "interval" | "mode" | "nb"
>;
type State = Partial<
  Pick<
    AffinityPlaylist,
    | "playlistId"
    | "name"
    | "coverVersion"
    | "lastBuiltAt"
    | "lastTrackCount"
    | "inviteUrl"
    | "inviteSetAt"
  >
>;

export function findAffinityByKey(
  ownerId: Types.ObjectId,
  key: string,
): Promise<AffinityPlaylist | null> {
  return AffinityPlaylistModel.findOne({ ownerId, key }).lean();
}

/** The owner's playlist with this id; null for a malformed or foreign id. */
export async function findAffinityById(
  ownerId: Types.ObjectId,
  id: string,
): Promise<AffinityPlaylist | null> {
  if (!Types.ObjectId.isValid(id)) {
    return null;
  }
  return AffinityPlaylistModel.findOne({ _id: id, ownerId }).lean();
}

/**
 * The playlist for this set of users that `memberId` can see: their own
 * first, else the oldest one another member created. Every member shares it.
 */
export async function findSharedAffinityByKey(
  memberId: Types.ObjectId,
  key: string,
): Promise<AffinityPlaylist | null> {
  const docs = await AffinityPlaylistModel.find({ key })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  return docs.find((d) => d.ownerId.equals(memberId)) ?? docs[0] ?? null;
}

/** A playlist `memberId` belongs to; null for a malformed or foreign id. */
export async function findAffinityForMember(
  memberId: Types.ObjectId,
  id: string,
): Promise<AffinityPlaylist | null> {
  if (!Types.ObjectId.isValid(id)) {
    return null;
  }
  return AffinityPlaylistModel.findOne({ _id: id, userIds: memberId }).lean();
}

/** Creates the playlist entry or updates its settings; state stays. */
export async function upsertAffinitySettings(
  ownerId: Types.ObjectId,
  settings: Settings,
): Promise<AffinityPlaylist> {
  const doc = await AffinityPlaylistModel.findOneAndUpdate(
    { ownerId, key: settings.key },
    { $set: settings, $setOnInsert: { ownerId } },
    { upsert: true, returnDocument: "after" },
  ).lean();
  return doc!;
}

export async function setAffinityState(
  id: Types.ObjectId,
  patch: State,
): Promise<void> {
  await AffinityPlaylistModel.updateOne({ _id: id }, { $set: patch });
}

/** Every playlist the user belongs to, whoever created it. */
export function listAffinityPlaylists(
  memberId: Types.ObjectId,
): Promise<AffinityPlaylist[]> {
  return AffinityPlaylistModel.find({ userIds: memberId })
    .sort({ lastBuiltAt: -1, createdAt: -1 })
    .lean();
}

/** Forgets the playlist; Spotify is not touched. */
export async function deleteAffinityPlaylist(
  ownerId: Types.ObjectId,
  id: string,
): Promise<boolean> {
  if (!Types.ObjectId.isValid(id)) {
    return false;
  }
  const { deletedCount } = await AffinityPlaylistModel.deleteOne({
    _id: id,
    ownerId,
  });
  return deletedCount === 1;
}
