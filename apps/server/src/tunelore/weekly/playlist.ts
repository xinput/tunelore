import type { Types } from "mongoose";

import { HttpError } from "../../tools/apis/queueHttpClient";
import type { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import { getSettings, setWeeklyState } from "../settings";
import cover from "./cover.jpg?inline";
import type { WeeklyTrack } from "./types";

export const WEEKLY_PLAYLIST_NAME = "Tunelore Weekly";
/** Bump when cover.jpg changes, so every playlist gets the new cover. */
export const WEEKLY_COVER_VERSION = 1;
const COVER_BASE64 = cover.slice(cover.indexOf(",") + 1);

export type PlaylistApi = Pick<
  SpotifyAPI,
  | "createPrivatePlaylist"
  | "replacePlaylist"
  | "setPlaylistDescription"
  | "setPlaylistCover"
  | "saveToLibrary"
>;

/** For example "Updated Fri 9 Oct · 12 new · 20 top · 18 for you". */
export function weeklyDescription(tracks: WeeklyTrack[], now: Date): string {
  const count = (pred: (t: WeeklyTrack) => boolean) =>
    tracks.filter(pred).length;
  const date = now
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    })
    .replace(/,/g, "");
  const fresh = count((t) => t.source === "release");
  const top = count((t) => t.source === "top");
  const forYou = count(
    (t) => t.source === "recommendation" || t.source === "fallback",
  );
  return `Updated ${date} · ${fresh} new · ${top} top · ${forYou} for you`;
}

/**
 * Uploads the Tunelore cover when the playlist does not have the current
 * version. A failure (for example 403 before the user granted
 * ugc-image-upload) is logged and retried on the next build.
 */
async function uploadCoverIfOutdated(
  userId: Types.ObjectId,
  spotify: PlaylistApi,
  playlistId: string,
): Promise<void> {
  const { weekly } = await getSettings(userId);
  if (weekly.coverVersion === WEEKLY_COVER_VERSION) {
    return;
  }
  try {
    await spotify.setPlaylistCover(playlistId, COVER_BASE64);
    await setWeeklyState(userId, { coverVersion: WEEKLY_COVER_VERSION });
  } catch (e) {
    logger.warn("Tunelore weekly: cover upload failed", e);
  }
}

async function createWeeklyPlaylist(
  userId: Types.ObjectId,
  spotify: PlaylistApi,
): Promise<string> {
  const playlistId = await spotify.createPrivatePlaylist(WEEKLY_PLAYLIST_NAME);
  // A new playlist has no cover yet.
  await setWeeklyState(userId, { playlistId, coverVersion: null });
  // Spotify does not always add a playlist created through the API to the
  // library. A failure is logged only; the tracks are written anyway.
  try {
    await spotify.saveToLibrary([`spotify:playlist:${playlistId}`]);
  } catch (e) {
    logger.warn("Tunelore weekly: saving playlist to library failed", e);
  }
  return playlistId;
}

/**
 * Writes the tracks to the user's weekly playlist. The stored id is used as
 * is: /me/playlists hides private playlists without the
 * playlist-read-private scope, so it cannot tell whether the playlist still
 * exists. A new playlist is created when none is stored or Spotify answers
 * 404 for the stored one; its id is saved at once. `lastBuiltAt` is left to
 * the caller.
 */
export async function writeWeeklyPlaylist(
  userId: Types.ObjectId,
  spotify: PlaylistApi,
  tracks: WeeklyTrack[],
  currentPlaylistId: string | null,
  now: Date,
): Promise<string> {
  if (tracks.length === 0) {
    throw new Error("Tunelore weekly: no tracks to write");
  }
  const uris = tracks.map((t) => t.uri);
  let playlistId =
    currentPlaylistId ?? (await createWeeklyPlaylist(userId, spotify));
  try {
    await spotify.replacePlaylist(playlistId, uris);
  } catch (e) {
    if (
      currentPlaylistId === null ||
      !(e instanceof HttpError && e.status === 404)
    ) {
      throw e;
    }
    playlistId = await createWeeklyPlaylist(userId, spotify);
    await spotify.replacePlaylist(playlistId, uris);
  }
  await spotify.setPlaylistDescription(
    playlistId,
    weeklyDescription(tracks, now),
  );
  await uploadCoverIfOutdated(userId, spotify, playlistId);
  return playlistId;
}
