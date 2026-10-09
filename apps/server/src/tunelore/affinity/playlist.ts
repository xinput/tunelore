import { HttpError } from "../../tools/apis/queueHttpClient";
import type { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import type { AffinityPlaylist } from "../models";
import cover from "./cover.jpg?inline";
import { setAffinityState } from "./store";

/** Bump when cover.jpg changes, so every playlist gets the new cover. */
export const AFFINITY_COVER_VERSION = 1;
const COVER_BASE64 = cover.slice(cover.indexOf(",") + 1);
/** Spotify's limit for one replace request. */
const REPLACE_LIMIT = 100;

export type AffinityPlaylistApi = Pick<
  SpotifyAPI,
  | "createPrivatePlaylist"
  | "replacePlaylist"
  | "addTracksToPlaylist"
  | "setPlaylistDetails"
  | "setPlaylistCover"
  | "saveToLibrary"
>;

async function createAffinityPlaylist(
  doc: AffinityPlaylist,
  spotify: AffinityPlaylistApi,
  name: string,
): Promise<string> {
  const playlistId = await spotify.createPrivatePlaylist(name);
  // A new playlist has no cover yet.
  await setAffinityState(doc._id, { playlistId, coverVersion: null });
  // Spotify does not always add a playlist created through the API to the
  // library. A failure is logged only; the tracks are written anyway.
  try {
    await spotify.saveToLibrary([`spotify:playlist:${playlistId}`]);
  } catch (e) {
    logger.warn("Tunelore affinity: saving playlist to library failed", e);
  }
  return playlistId;
}

async function replaceTracks(
  spotify: AffinityPlaylistApi,
  playlistId: string,
  uris: string[],
): Promise<void> {
  await spotify.replacePlaylist(playlistId, uris.slice(0, REPLACE_LIMIT));
  if (uris.length > REPLACE_LIMIT) {
    await spotify.addTracksToPlaylist(playlistId, uris.slice(REPLACE_LIMIT));
  }
}

/**
 * Writes the tracks to the stored playlist, like the weekly playlist: the
 * stored id is used as is, and a new private playlist is created when none
 * is stored or Spotify answers 404. A failed cover upload is logged and
 * retried on the next update. Returns the playlist id written to.
 */
export async function writeAffinityPlaylist(
  doc: AffinityPlaylist,
  spotify: AffinityPlaylistApi,
  uris: string[],
  name: string,
  description: string,
): Promise<string> {
  let playlistId =
    doc.playlistId ?? (await createAffinityPlaylist(doc, spotify, name));
  let coverVersion = doc.playlistId ? doc.coverVersion : null;
  try {
    await replaceTracks(spotify, playlistId, uris);
  } catch (e) {
    if (
      doc.playlistId === null ||
      !(e instanceof HttpError && e.status === 404)
    ) {
      throw e;
    }
    playlistId = await createAffinityPlaylist(doc, spotify, name);
    coverVersion = null;
    await replaceTracks(spotify, playlistId, uris);
  }
  await spotify.setPlaylistDetails(playlistId, { name, description });
  if (coverVersion !== AFFINITY_COVER_VERSION) {
    try {
      await spotify.setPlaylistCover(playlistId, COVER_BASE64);
      await setAffinityState(doc._id, { coverVersion: AFFINITY_COVER_VERSION });
    } catch (e) {
      logger.warn("Tunelore affinity: cover upload failed", e);
    }
  }
  return playlistId;
}
