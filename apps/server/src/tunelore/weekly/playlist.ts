import type { Types } from "mongoose";

import { HttpError } from "../../tools/apis/queueHttpClient";
import type { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { setWeeklyState } from "../settings";
import type { WeeklyTrack } from "./types";

export const WEEKLY_PLAYLIST_NAME = "Tunelore Weekly";

export type PlaylistApi = Pick<
  SpotifyAPI,
  "createPrivatePlaylist" | "replacePlaylist" | "setPlaylistDescription"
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

async function createWeeklyPlaylist(
  userId: Types.ObjectId,
  spotify: PlaylistApi,
): Promise<string> {
  const playlistId = await spotify.createPrivatePlaylist(WEEKLY_PLAYLIST_NAME);
  await setWeeklyState(userId, { playlistId });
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
  return playlistId;
}
