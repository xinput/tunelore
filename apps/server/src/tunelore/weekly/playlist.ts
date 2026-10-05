import type { Types } from "mongoose";

import type { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { setWeeklyState } from "../settings";
import type { WeeklyTrack } from "./types";

export const WEEKLY_PLAYLIST_NAME = "Tunelore Weekly";

export type PlaylistApi = Pick<
  SpotifyAPI,
  | "playlists"
  | "createPrivatePlaylist"
  | "replacePlaylist"
  | "setPlaylistDescription"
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
 * Writes the tracks to the user's weekly playlist, creating it when the stored
 * one is missing (never created, or deleted in Spotify). A new playlist id is
 * saved at once; `lastBuiltAt` is left to the caller.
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
  let playlistId = currentPlaylistId;
  if (
    playlistId === null ||
    !(await spotify.playlists()).some((p) => p.id === playlistId)
  ) {
    playlistId = await spotify.createPrivatePlaylist(WEEKLY_PLAYLIST_NAME);
    await setWeeklyState(userId, { playlistId });
  }
  await spotify.replacePlaylist(
    playlistId,
    tracks.map((t) => t.uri),
  );
  await spotify.setPlaylistDescription(
    playlistId,
    weeklyDescription(tracks, now),
  );
  return playlistId;
}
