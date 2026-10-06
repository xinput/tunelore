import type { Types } from "mongoose";

import { ArtistModel } from "../database/Models";
import { UntrackedArtistModel, type UntrackedArtist } from "./models";
import { unwatchArtist } from "./watchlist";
import { artistKey } from "./weekly/normalize";

/** Stop release and concert tracking for an artist. Listening stats stay. */
export async function untrackArtist(
  userId: Types.ObjectId,
  artistId: string,
  artistName: string,
): Promise<void> {
  await UntrackedArtistModel.updateOne(
    { userId, artistId },
    { $setOnInsert: { userId, artistId, artistName, at: new Date() } },
    { upsert: true },
  );
  await unwatchArtist(userId, artistId);
}

/** Track an artist again. The next release sync adds it back to the watchlist. */
export async function retrackArtist(
  userId: Types.ObjectId,
  artistId: string,
): Promise<void> {
  await UntrackedArtistModel.deleteOne({ userId, artistId });
}

/**
 * Untracked (ignored) artists, by name. `inLibrary` says whether Tunelore has
 * the artist (an artist page to link to); recommended artists often do not.
 */
export async function listUntrackedArtists(
  userId: Types.ObjectId,
): Promise<(Omit<UntrackedArtist, "userId"> & { inLibrary: boolean })[]> {
  const rows = await UntrackedArtistModel.find({ userId })
    .select({ _id: 0, __v: 0, userId: 0 })
    .collation({ locale: "en" })
    .sort({ artistName: 1 })
    .lean();
  const known = await ArtistModel.find(
    { id: { $in: rows.map((r) => r.artistId) } },
    { id: 1 },
  ).lean();
  const inLibrary = new Set(known.map((a) => a.id));
  return rows.map((r) => ({ ...r, inLibrary: inLibrary.has(r.artistId) }));
}

/** Ignored artists are never recommended: Spotify ids and artist keys. */
export async function ignoredArtists(
  userId: Types.ObjectId,
): Promise<{ ids: Set<string>; names: Set<string> }> {
  const rows = await UntrackedArtistModel.find({ userId })
    .select({ artistId: 1, artistName: 1 })
    .lean();
  return {
    ids: new Set(rows.map((r) => r.artistId)),
    names: new Set(rows.map((r) => artistKey(r.artistName))),
  };
}
