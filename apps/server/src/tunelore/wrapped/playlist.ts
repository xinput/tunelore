import type { Types } from "mongoose";

import type { User } from "../../database/schemas/user";
import { type WrappedPlaylist, WrappedPlaylistModel } from "../models";
import {
  type StoredPlaylistApi,
  writeStoredPlaylist,
} from "../playlists/stored";
import { ignoredArtists } from "../untracked";
import cover from "./cover.jpg?inline";
import { userTimezone, yearRange } from "./period";
import { topSongs } from "./queries";
import { NoPlaysError } from "./types";

/** Bump when cover.jpg changes, so every playlist gets the new cover. */
export const WRAPPED_COVER_VERSION = 1;
export const WRAPPED_PLAYLIST_SIZE = 50;
const COVER_BASE64 = cover.slice(cover.indexOf(",") + 1);
/** Extra rows fetched so ignored artists can be dropped and the size still met. */
const IGNORED_HEADROOM = 50;

export class WrappedBuildRunningError extends Error {
  constructor() {
    super("Tunelore wrapped: playlist is already updating");
  }
}

export function wrappedPlaylistName(year: number): string {
  return `Tunelore Top ${year}`;
}

/** For example "Your top songs of 2026 · Updated Sat 10 Oct". */
export function wrappedDescription(year: number, now: Date): string {
  const date = now
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    })
    .replace(/,/g, "");
  return `Your top songs of ${year} · Updated ${date}`;
}

export function findWrappedPlaylist(
  userId: Types.ObjectId,
  year: number,
): Promise<WrappedPlaylist | null> {
  return WrappedPlaylistModel.findOne({ userId, year }).lean();
}

/** User + year pairs being built; one server process, so memory is enough. */
const running = new Set<string>();

/**
 * Writes the year's top songs, minus the user's ignored artists, to the
 * user's "Tunelore Top <year>" playlist. A year without songs throws
 * NoPlaysError before Spotify is touched; a second build while one runs
 * throws WrappedBuildRunningError.
 */
export async function buildWrappedPlaylist(
  user: User,
  year: number,
  spotify: StoredPlaylistApi,
  now = new Date(),
): Promise<WrappedPlaylist> {
  const userId = user._id as Types.ObjectId;
  const lock = `${userId.toString()}:${year}`;
  if (running.has(lock)) {
    throw new WrappedBuildRunningError();
  }
  running.add(lock);
  try {
    const { start, end } = yearRange(year, userTimezone(user), now);
    const ignored = await ignoredArtists(userId);
    const uris = (
      await topSongs(user, start, end, WRAPPED_PLAYLIST_SIZE + IGNORED_HEADROOM)
    )
      .filter((s) => !ignored.ids.has(s.artistId))
      .slice(0, WRAPPED_PLAYLIST_SIZE)
      .map((s) => `spotify:track:${s.id}`);
    if (uris.length === 0) {
      throw new NoPlaysError();
    }
    const doc = await WrappedPlaylistModel.findOneAndUpdate(
      { userId, year },
      { $setOnInsert: { userId, year } },
      { upsert: true, returnDocument: "after" },
    ).lean();
    await writeStoredPlaylist(
      { playlistId: doc.playlistId, coverVersion: doc.coverVersion },
      async (patch) => {
        await WrappedPlaylistModel.updateOne({ _id: doc._id }, { $set: patch });
      },
      spotify,
      uris,
      {
        name: wrappedPlaylistName(year),
        description: wrappedDescription(year, now),
        coverBase64: COVER_BASE64,
        coverVersion: WRAPPED_COVER_VERSION,
        logTag: "wrapped",
      },
    );
    const saved = await WrappedPlaylistModel.findOneAndUpdate(
      { _id: doc._id },
      { $set: { lastBuiltAt: now, lastTrackCount: uris.length } },
      { returnDocument: "after" },
    ).lean();
    return saved!;
  } finally {
    running.delete(lock);
  }
}
